import {
  Inject,
  Logger,
  OnApplicationShutdown,
  OnModuleDestroy,
  OnModuleInit,
  forwardRef,
} from '@nestjs/common';
import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { ConfigService } from '@nestjs/config';
import { Server, Socket } from 'socket.io';
import { parse as parseCookie } from 'cookie';
import { AuthService } from '../../auth/services/auth.service';
import { SessionService } from '../../auth/services/session.service';
import { RoomRepository } from '../repositories/room.repository';
import { RoomPresenceService } from '../services/room-presence.service';
import { MultiplayerGameService } from '../services/multiplayer-game.service';
import { RoomService } from '../services/room.service';
import { ChatService } from '../services/chat.service';
import { ModerationService } from '../../moderation/services/moderation.service';
import { RoomDto } from '../dto/room.dto';
import {
  CHAT_BURST,
  CHAT_BURST_WINDOW_MS,
  LOBBY_BROADCAST_DEBOUNCE_MS,
  LOBBY_ROOM,
  ROOM_HOST_GONE_GRACE_MS,
  ROOM_PLAYER_GONE_GRACE_MS,
  ROOM_PRESENCE_STALE_MS,
  ROOM_SWEEP_INTERVAL_MS,
  SCOREBOARD_BROADCAST_DEBOUNCE_MS,
  SESSION_COOKIE_NAME,
} from '../../consts';

/** Every socket one player has open, to act on them wherever they connected. */
const socketsOf = (userId: string) => `user:${userId}`;

@WebSocketGateway({
  cors: {
    origin: [
      process.env.FRONTEND_URL || 'http://localhost:3000',
      'http://127.0.0.1:3000',
    ],
    credentials: true,
  },
})
export class RoomsGateway
  implements
    OnGatewayConnection,
    OnGatewayDisconnect,
    OnModuleInit,
    OnModuleDestroy,
    OnApplicationShutdown
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(RoomsGateway.name);

  private sweepTimer?: ReturnType<typeof setInterval>;

  /** Pending coalesced lobby broadcast, if a change has been announced. */
  private lobbyTimer?: ReturnType<typeof setTimeout>;

  /** roomId -> pending coalesced standings broadcast. */
  private readonly standingsTimers = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();

  /**
   * roomId -> the online set this instance last broadcast, so a heartbeat only
   * emits when the room actually changed. Purely a cache: losing it on restart
   * costs one redundant emit, never a missed one.
   */
  private readonly lastBroadcast = new Map<string, string>();

  /** Disconnects still being recorded, which a shutdown has to wait for. */
  private readonly departures = new Set<Promise<void>>();

  constructor(
    private readonly sessionService: SessionService,
    private readonly authService: AuthService,
    private readonly roomRepository: RoomRepository,
    private readonly presence: RoomPresenceService,
    // The game service emits through this gateway, so the two refer to each
    // other; forwardRef is what lets Nest build the pair.
    @Inject(forwardRef(() => MultiplayerGameService))
    private readonly gameService: MultiplayerGameService,
    @Inject(forwardRef(() => RoomService))
    private readonly roomService: RoomService,
    private readonly chat: ChatService,
    private readonly moderation: ModerationService,
    config: ConfigService,
  ) {
    this.chatEnabled = config.get<string>('CHAT_ENABLED') === 'true';
  }

  /** Off until a message is checked before it is broadcast (CAR-356). */
  private readonly chatEnabled: boolean;

  onModuleInit(): void {
    // Every instance sweeps; the claim inside makes each room announce once.
    this.sweepTimer = setInterval(() => {
      void this.sweepHostGraces();
    }, ROOM_SWEEP_INTERVAL_MS);
    this.sweepTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.lobbyTimer) {
      clearTimeout(this.lobbyTimer);
    }
    for (const timer of this.standingsTimers.values()) {
      clearTimeout(timer);
    }
    this.standingsTimers.clear();
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
    }
  }

  /**
   * Closing the server disconnects everyone at once, and nothing waits for the
   * handlers. Each writes the grace that keeps a player's seat until they
   * reconnect to the next instance, so Redis has to outlive them.
   */
  async onApplicationShutdown(): Promise<void> {
    await Promise.allSettled(this.departures);
  }

  async handleConnection(client: Socket): Promise<void> {
    try {
      const cookieHeader = client.handshake.headers.cookie;
      if (!cookieHeader) {
        client.disconnect();
        return;
      }

      const cookies = parseCookie(cookieHeader);
      const sessionId = cookies[SESSION_COOKIE_NAME];
      if (!sessionId) {
        client.disconnect();
        return;
      }

      // Validate session exists. Any player with a session may hold a socket,
      // account or not — room membership is what the joinRoom handler checks.
      await this.sessionService.getSession(sessionId);

      // Resolve user
      const user = await this.authService.getUserBySessionId(sessionId);

      client.data.userId = user.id;
      client.data.sessionId = sessionId;
      // Read once here rather than per message: a chat line carries its
      // author's name, and the room list is not keyed by it.
      client.data.displayName = user.displayName;
      client.data.avatarUrl = user.avatarUrl ?? undefined;

      await client.join(socketsOf(user.id));

      this.logger.debug(`Client connected: ${client.id} (user ${user.id})`);
      client.emit('authenticated');
    } catch {
      client.disconnect();
    }
  }

  async handleDisconnect(client: Socket): Promise<void> {
    const departure = this.recordDeparture(client);
    this.departures.add(departure);
    try {
      await departure;
    } finally {
      this.departures.delete(departure);
    }
  }

  private async recordDeparture(client: Socket): Promise<void> {
    const userId = client.data.userId as string | undefined;
    const roomIds = (client.data.roomIds as Set<string>) ?? new Set<string>();

    if (userId) {
      for (const roomId of roomIds) {
        await this.socketGone(client, roomId, userId);
      }
    }

    this.logger.debug(`Client disconnected: ${client.id}`);
  }

  private async socketGone(
    client: Socket,
    roomId: string,
    userId: string,
  ): Promise<void> {
    const lastSeen = await this.presence.leave(roomId, userId, client.id);
    await this.emitPresenceUpdate(roomId);

    // Another socket still counts them in, but it may be one that died with its
    // instance and will never disconnect. So the countdown runs from when that
    // one would lapse; a socket that is really there cancels it by heartbeat.
    const goneFrom =
      lastSeen === undefined ? Date.now() : lastSeen + ROOM_PRESENCE_STALE_MS;

    // A refresh looks exactly like this, so the seat is only forfeit once
    // enough time has passed that it cannot have been one.
    await this.presence.startPlayerGrace(
      roomId,
      userId,
      goneFrom + ROOM_PLAYER_GONE_GRACE_MS,
    );

    try {
      const room = await this.roomRepository.findById(roomId);
      if (
        room &&
        room.hostId === userId &&
        (room.status === 'WAITING' || room.status === 'PLAYING')
      ) {
        // A grace period, so a refresh does not read as the host leaving.
        await this.presence.startHostGrace(
          roomId,
          goneFrom + ROOM_HOST_GONE_GRACE_MS,
        );
      }
    } catch {
      /* room may already be deleted */
    }
  }

  /** False when the socket closed meanwhile, so it must not count as here. */
  private async markPresent(
    client: Socket,
    roomId: string,
    userId: string,
  ): Promise<boolean> {
    await this.presence.join(roomId, userId, client.id);
    if (client.connected) {
      return true;
    }

    // Its disconnect may have been handled before this entry was written, and
    // there will not be another one to take it back out.
    await this.socketGone(client, roomId, userId);
    return false;
  }

  /** Takes back a host-disconnect countdown, or the announcement it led to. */
  private async hostIsBack(roomId: string, userId: string): Promise<void> {
    const room = await this.roomRepository.findById(roomId);
    if (room?.hostId !== userId) {
      return;
    }

    // Either the countdown is still running, or it already fired and the room
    // is sitting on a "host disconnected" it needs taking back.
    const wasPending = await this.presence.cancelHostGrace(roomId);
    const wasAnnounced = await this.presence.clearHostAnnounced(roomId);
    if (wasPending || wasAnnounced) {
      this.server.to(roomId).emit('hostReconnected', { roomId });
      this.logger.debug(
        `Host reconnected, cancelled disconnect timer for room ${roomId}`,
      );
    }
  }

  @SubscribeMessage('joinRoom')
  async handleJoinRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { roomId: string },
  ): Promise<void> {
    const userId = client.data.userId as string | undefined;
    if (!userId || !payload.roomId) {
      return;
    }

    // Validate user is a member of the room
    const player = await this.roomRepository.findPlayerInRoom(
      payload.roomId,
      userId,
    );
    if (!player) {
      return;
    }

    // The game ended while they were gone, but they are back within the grace:
    // it was a refresh, and the results must not say they left.
    if (
      player.leftEarly &&
      (await this.presence.isPlayerGracePending(payload.roomId, userId))
    ) {
      await this.roomRepository.setLeftEarly(payload.roomId, [userId], false);
      this.standingsChanged(payload.roomId);
    }

    await client.join(payload.roomId);

    if (!client.data.roomIds) {
      client.data.roomIds = new Set<string>();
    }
    (client.data.roomIds as Set<string>).add(payload.roomId);

    if (!(await this.markPresent(client, payload.roomId, userId))) {
      return;
    }
    await this.presence.cancelPlayerGrace(payload.roomId, userId);
    await this.emitPresenceUpdate(payload.roomId);
    await this.hostIsBack(payload.roomId, userId);

    if (this.chatEnabled) {
      client.emit('messageHistory', {
        channel: payload.roomId,
        messages: await this.chat.history(payload.roomId),
        // Strikes outlive the socket, so the panel has to be told on the way
        // in. Without it, rejoining offers a box that cannot send.
        muted: await this.chat.isMuted(payload.roomId, userId),
      });
    }

    this.logger.debug(`Client ${client.id} joined room ${payload.roomId}`);
  }

  @SubscribeMessage('leaveRoom')
  async handleLeaveRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { roomId: string },
  ): Promise<void> {
    if (!payload.roomId) {
      return;
    }
    await client.leave(payload.roomId);

    const userId = client.data.userId as string | undefined;
    if (userId) {
      (client.data.roomIds as Set<string> | undefined)?.delete(payload.roomId);
      await this.presence.leave(payload.roomId, userId, client.id);
      await this.emitPresenceUpdate(payload.roomId);
    }

    this.logger.debug(`Client ${client.id} left room ${payload.roomId}`);
  }

  /**
   * Keeps the socket's entry fresh. Without it the heartbeat lapses and the
   * room drops them, which is what should happen to a dead instance members and
   * not to a live one. It also proves the player is here, so a countdown started
   * by another of their sockets closing is called off.
   */
  @SubscribeMessage('heartbeat')
  async handleHeartbeat(@ConnectedSocket() client: Socket): Promise<void> {
    const userId = client.data.userId as string | undefined;
    const roomIds = (client.data.roomIds as Set<string>) ?? new Set<string>();
    if (!userId) {
      return;
    }

    for (const roomId of roomIds) {
      // A tab left open after the player gave up their seat in another one must
      // not put them back in the room.
      if (!(await this.roomRepository.findPlayerInRoom(roomId, userId))) {
        continue;
      }
      if (!(await this.markPresent(client, roomId, userId))) {
        return;
      }
      // Every disconnect starts the seat countdown along with the host's, so
      // without one pending there is no need to look the host up.
      if (await this.presence.cancelPlayerGrace(roomId, userId)) {
        await this.hostIsBack(roomId, userId);
      }
      // A member lost with their instance produces no disconnect event, so the
      // survivors only learn they are gone when someone next reads presence.
      await this.emitPresenceUpdate(roomId, { onlyIfChanged: true });
    }
  }

  private async sweepHostGraces(): Promise<void> {
    try {
      const roomIds = await this.presence.claimLapsedHostGraces();
      for (const roomId of roomIds) {
        const room = await this.roomRepository.findById(roomId);
        if (room && (await this.isOnline(roomId, room.hostId))) {
          continue;
        }
        await this.presence.markHostAnnounced(roomId);
        this.server.to(roomId).emit('hostDisconnected', { roomId });
        this.logger.debug(`Host disconnect emitted for room ${roomId}`);
      }
    } catch (err) {
      this.logger.error(
        'host-disconnect sweep failed',
        err instanceof Error ? err.stack : String(err),
      );
    }

    try {
      const seats = await this.presence.claimForfeitedSeats();
      for (const { roomId, userId } of seats) {
        // They came back just as the countdown was being written, too soon to
        // have cancelled it.
        if (await this.isOnline(roomId, userId)) {
          continue;
        }
        await this.roomService.releaseSeat(roomId, userId);
        this.logger.debug(`Released seat of ${userId} in room ${roomId}`);
      }
    } catch (err) {
      this.logger.error(
        'seat sweep failed',
        err instanceof Error ? err.stack : String(err),
      );
    }
  }

  private async isOnline(roomId: string, userId: string): Promise<boolean> {
    return (await this.presence.onlineUserIds(roomId)).includes(userId);
  }

  private async emitPresenceUpdate(
    roomId: string,
    { onlyIfChanged = false }: { onlyIfChanged?: boolean } = {},
  ): Promise<void> {
    try {
      const onlineUserIds = await this.presence.onlineUserIds(roomId);

      const signature = [...onlineUserIds].sort().join(',');
      const previous = this.lastBroadcast.get(roomId);
      const shrank =
        previous !== undefined &&
        previous.split(',').length > onlineUserIds.length;
      if (onlyIfChanged && this.lastBroadcast.get(roomId) === signature) {
        return;
      }
      // An empty room is over, so drop its entry rather than grow the map.
      if (onlineUserIds.length) {
        this.lastBroadcast.set(roomId, signature);
      } else {
        this.lastBroadcast.delete(roomId);
      }

      this.server.to(roomId).emit('presenceUpdate', { roomId, onlineUserIds });
      this.lobbyChanged();

      // Someone left: whoever is still here may now be the last to finish.
      if (shrank) {
        await this.gameService.reconcileCompletion(roomId);
      }
    } catch (err) {
      this.logger.error(
        `emitPresenceUpdate failed for room ${roomId}`,
        err instanceof Error ? err.stack : String(err),
      );
    }
  }

  /** They gave up their seat, so none of their open tabs counts them in. */
  async playerLeft(roomId: string, userId: string): Promise<void> {
    await this.presence.remove(roomId, userId);
    await this.emitPresenceUpdate(roomId);
  }

  /**
   * Tells one player they are out, so their tab can act on it, then takes
   * their sockets out of the room whether or not it does.
   */
  emitPlayerRemoved(roomId: string, userId: string): void {
    try {
      this.server.to(roomId).emit('playerRemoved', { roomId, userId });
      this.server.in(socketsOf(userId)).socketsLeave(roomId);
    } catch (err) {
      this.logger.error(
        `emitPlayerRemoved failed for room ${roomId}`,
        err instanceof Error ? err.stack : String(err),
      );
    }
  }

  /**
   * Something a browser would notice has changed. The list is rebuilt and sent
   * once per tick rather than per change: a room filling fires join after
   * join and then a start within a second, and each would otherwise be a
   * broadcast and a re-render for everyone watching.
   */
  lobbyChanged(): void {
    if (this.lobbyTimer) {
      return;
    }
    this.lobbyTimer = setTimeout(() => {
      this.lobbyTimer = undefined;
      void this.broadcastLobby();
    }, LOBBY_BROADCAST_DEBOUNCE_MS);
    this.lobbyTimer.unref?.();
  }

  private async broadcastLobby(): Promise<void> {
    try {
      const rooms = await this.roomService.listOpenRooms();
      this.server.to(LOBBY_ROOM).emit('lobbyUpdated', { rooms });
    } catch (err) {
      this.logger.error(
        'broadcastLobby failed',
        err instanceof Error ? err.stack : String(err),
      );
    }
  }

  /**
   * The whole list, not a delta. A handful of rooms makes reconciliation cost
   * more than it saves; worth revisiting past roughly fifty.
   */
  @SubscribeMessage('joinLobby')
  async handleJoinLobby(@ConnectedSocket() client: Socket): Promise<void> {
    await client.join(LOBBY_ROOM);
    client.emit('lobbyUpdated', {
      rooms: await this.roomService.listOpenRooms(),
    });
  }

  @SubscribeMessage('leaveLobby')
  async handleLeaveLobby(@ConnectedSocket() client: Socket): Promise<void> {
    await client.leave(LOBBY_ROOM);
  }

  /**
   * A message reaches the room the sender is already in. The seat is checked
   * as well as the socket, which outlives it when they leave from another tab.
   */
  @SubscribeMessage('sendMessage')
  async handleSendMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { roomId?: string; text?: string },
  ): Promise<void> {
    const userId = client.data.userId as string | undefined;
    if (!this.chatEnabled || !userId) {
      return;
    }

    const channel = payload.roomId;
    if (!channel || !client.rooms.has(channel)) {
      return;
    }
    if (!(await this.roomRepository.findPlayerInRoom(channel, userId))) {
      return;
    }

    // Refused here, not merely hidden: a client that missed the update must
    // not be able to talk into a room its host closed.
    if (!(await this.roomRepository.isChatEnabled(channel))) {
      client.emit('messageRefused', { reason: 'closed' });
      return;
    }

    const text = this.chat.clean(payload.text ?? '');
    if (!text) {
      return;
    }

    if (!this.claimChatSlot(client)) {
      client.emit('messageRefused', { reason: 'tooFast' });
      return;
    }

    if (await this.chat.isMuted(channel, userId)) {
      client.emit('messageRefused', { reason: 'muted' });
      return;
    }

    const author = {
      userId,
      displayName: (client.data.displayName as string) ?? 'Someone',
      avatarUrl: client.data.avatarUrl as string | undefined,
    };

    const judgment = await this.moderation.judge(text);
    if (judgment.verdict !== 'allow') {
      // The question and the score, never the message: a line that was
      // refused is still something a person wrote about a person.
      this.logger.log(
        `Message ${judgment.verdict}: ${judgment.worst} at ${judgment.score?.toFixed(2)}`,
      );

      // Anything else is the provider being unreachable, which is the
      // sender's business and nobody else's.
      if (judgment.verdict !== 'block') {
        client.emit('messageRefused', { reason: judgment.verdict });
        return;
      }

      const { left } = await this.chat.strike(channel, userId);
      const marker = await this.chat.append(channel, author, '', true);
      this.server.to(channel).emit('message', { channel, message: marker });

      if (left === 0) {
        const notice = await this.chat.announce(
          channel,
          `${author.displayName} can no longer chat in this room.`,
        );
        this.server.to(channel).emit('message', { channel, message: notice });
      }

      client.emit('messageRefused', { reason: 'block', strikesLeft: left });
      return;
    }

    const message = await this.chat.append(channel, author, text);

    this.server.to(channel).emit('message', { channel, message });
  }

  private claimChatSlot(client: Socket): boolean {
    const now = Date.now();
    const recent = ((client.data.chatSentAt as number[]) ?? []).filter(
      (at) => now - at < CHAT_BURST_WINDOW_MS,
    );
    if (recent.length >= CHAT_BURST) {
      client.data.chatSentAt = recent;
      return false;
    }
    recent.push(now);
    client.data.chatSentAt = recent;
    return true;
  }

  emitRoomUpdate(roomId: string, room: RoomDto): void {
    this.lobbyChanged();
    try {
      this.server.to(roomId).emit('roomUpdated', room);
    } catch (err) {
      this.logger.error(
        `emitRoomUpdate failed for room ${roomId}`,
        err instanceof Error ? err.stack : String(err),
      );
    }
  }

  /**
   * Standings only. A scoreboard's rounds are scoped to what the reader has
   * played, so the whole thing cannot go to the room without spoiling a round
   * for whoever is still on it. Totals are already shared.
   *
   * Coalesced per room: twenty players finishing within a second is one
   * broadcast, not twenty. Each used to be a refetch from every client.
   */
  standingsChanged(roomId: string): void {
    if (this.standingsTimers.has(roomId)) {
      return;
    }

    const timer = setTimeout(() => {
      this.standingsTimers.delete(roomId);
      void this.broadcastStandings(roomId);
    }, SCOREBOARD_BROADCAST_DEBOUNCE_MS);

    timer.unref?.();
    this.standingsTimers.set(roomId, timer);
  }

  private async broadcastStandings(roomId: string): Promise<void> {
    try {
      const standings = await this.gameService.getStandings(roomId);
      this.server.to(roomId).emit('standingsUpdated', { standings });
    } catch (err) {
      this.logger.error(
        `broadcastStandings failed for room ${roomId}`,
        err instanceof Error ? err.stack : String(err),
      );
    }
  }

  emitPlayerRoundComplete(
    roomId: string,
    data: {
      userId: string;
      displayName: string;
      roundIndex: number;
      isFirstSolve: boolean;
    },
  ): void {
    try {
      this.server.to(roomId).emit('playerRoundComplete', data);
    } catch (err) {
      this.logger.error(
        `emitPlayerRoundComplete failed for room ${roomId}`,
        err,
      );
    }
  }
}
