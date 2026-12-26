import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { AuthService } from '../../auth/services/auth.service';
import { SessionService } from '../../auth/services/session.service';
import { RoomRepository } from '../repositories/room.repository';
import { RoomPresenceService } from '../services/room-presence.service';
import { MultiplayerGameService } from '../services/multiplayer-game.service';
import { RoomService } from '../services/room.service';
import { ChatService } from '../services/chat.service';
import { ModerationService } from '../../moderation/services/moderation.service';
import { RoomsGateway } from './rooms.gateway';
import {
  ROOM_HOST_GONE_GRACE_MS,
  ROOM_PLAYER_GONE_GRACE_MS,
  ROOM_PRESENCE_STALE_MS,
} from '../../consts';

describe('RoomsGateway chat', () => {
  const rooms = { isChatEnabled: jest.fn(), findPlayerInRoom: jest.fn() };
  const chat = {
    clean: jest.fn((text: string) => text.trim()),
    isMuted: jest.fn().mockResolvedValue(false),
    append: jest.fn(),
  };
  const moderation = { judge: jest.fn() };
  let gateway: RoomsGateway;

  const client = (roomId: string) =>
    ({
      data: { userId: 'user-1', displayName: 'Charly' },
      rooms: new Set([roomId]),
      emit: jest.fn(),
    }) as never;

  beforeEach(async () => {
    jest.clearAllMocks();
    rooms.findPlayerInRoom.mockResolvedValue({ id: 'player-1' });
    const module = await Test.createTestingModule({
      providers: [
        RoomsGateway,
        { provide: SessionService, useValue: {} },
        { provide: AuthService, useValue: {} },
        { provide: RoomRepository, useValue: rooms },
        { provide: RoomPresenceService, useValue: {} },
        { provide: MultiplayerGameService, useValue: {} },
        { provide: RoomService, useValue: {} },
        { provide: ChatService, useValue: chat },
        { provide: ModerationService, useValue: moderation },
        { provide: ConfigService, useValue: { get: () => 'true' } },
      ],
    }).compile();
    gateway = module.get(RoomsGateway);
    (gateway as unknown as { server: unknown }).server = {
      to: () => ({ emit: jest.fn() }),
    };
  });

  // A client that missed the update still has a text box; the server is
  // what keeps the room quiet.
  it('refuses a message to a room whose host closed the chat', async () => {
    rooms.isChatEnabled.mockResolvedValue(false);
    const sender = client('room-1');

    await gateway.handleSendMessage(sender, { roomId: 'room-1', text: 'hi' });

    expect((sender as { emit: jest.Mock }).emit).toHaveBeenCalledWith(
      'messageRefused',
      { reason: 'closed' },
    );
    expect(moderation.judge).not.toHaveBeenCalled();
    expect(chat.append).not.toHaveBeenCalled();
  });

  it('lets a message through while the chat is open', async () => {
    rooms.isChatEnabled.mockResolvedValue(true);
    moderation.judge.mockResolvedValue({ verdict: 'allow' });
    chat.append.mockResolvedValue({ id: 'm1' });

    await gateway.handleSendMessage(client('room-1'), {
      roomId: 'room-1',
      text: 'hi',
    });

    expect(chat.append).toHaveBeenCalled();
  });

  it('drops a message from a socket whose player has lost their seat', async () => {
    rooms.isChatEnabled.mockResolvedValue(true);
    rooms.findPlayerInRoom.mockResolvedValue(null);

    await gateway.handleSendMessage(client('room-1'), {
      roomId: 'room-1',
      text: 'hi',
    });

    expect(moderation.judge).not.toHaveBeenCalled();
    expect(chat.append).not.toHaveBeenCalled();
  });

  it("takes a removed player's sockets out of the room after telling them", () => {
    const calls: string[] = [];
    (gateway as unknown as { server: unknown }).server = {
      to: () => ({ emit: (event: string) => calls.push(event) }),
      in: (sockets: string) => ({
        socketsLeave: (room: string) => calls.push(`${sockets} left ${room}`),
      }),
    };

    gateway.emitPlayerRemoved('room-1', 'user-1');

    expect(calls).toEqual(['playerRemoved', 'user:user-1 left room-1']);
  });
});

describe('RoomsGateway presence', () => {
  const NOW = 1_800_000_000_000;
  const ROOM = 'room-1';
  const rooms = { findPlayerInRoom: jest.fn(), findById: jest.fn() };
  const presence = {
    join: jest.fn(),
    leave: jest.fn(),
    remove: jest.fn(),
    onlineUserIds: jest.fn(),
    startPlayerGrace: jest.fn(),
    cancelPlayerGrace: jest.fn(),
    startHostGrace: jest.fn(),
    cancelHostGrace: jest.fn(),
    clearHostAnnounced: jest.fn(),
    markHostAnnounced: jest.fn(),
    claimLapsedHostGraces: jest.fn(),
    claimForfeitedSeats: jest.fn(),
  };
  const roomService = { releaseSeat: jest.fn(), listOpenRooms: jest.fn() };
  const emit = jest.fn();
  let gateway: RoomsGateway;

  const socket = (userId: string, connected = true) =>
    ({
      id: 'socket-1',
      connected,
      data: { userId, roomIds: new Set([ROOM]) },
      join: jest.fn(),
      emit: jest.fn(),
    }) as never;

  const sweep = () =>
    (
      gateway as unknown as { sweepHostGraces: () => Promise<void> }
    ).sweepHostGraces();

  beforeEach(async () => {
    jest.resetAllMocks();
    jest.useFakeTimers({ now: NOW });
    rooms.findPlayerInRoom.mockResolvedValue({ id: 'player-1' });
    rooms.findById.mockResolvedValue({
      id: ROOM,
      hostId: 'host',
      status: 'WAITING',
    });
    presence.onlineUserIds.mockResolvedValue([]);
    presence.claimLapsedHostGraces.mockResolvedValue([]);
    presence.claimForfeitedSeats.mockResolvedValue([]);

    const module = await Test.createTestingModule({
      providers: [
        RoomsGateway,
        { provide: SessionService, useValue: {} },
        { provide: AuthService, useValue: {} },
        { provide: RoomRepository, useValue: rooms },
        { provide: RoomPresenceService, useValue: presence },
        {
          provide: MultiplayerGameService,
          useValue: { reconcileCompletion: jest.fn() },
        },
        { provide: RoomService, useValue: roomService },
        { provide: ChatService, useValue: {} },
        { provide: ModerationService, useValue: {} },
        { provide: ConfigService, useValue: { get: () => 'false' } },
      ],
    }).compile();
    gateway = module.get(RoomsGateway);
    (gateway as unknown as { server: unknown }).server = {
      to: () => ({ emit }),
    };
  });

  afterEach(() => jest.useRealTimers());

  it('starts both countdowns at once when the last socket closes', async () => {
    presence.leave.mockResolvedValue(undefined);

    await gateway.handleDisconnect(socket('host'));

    expect(presence.leave).toHaveBeenCalledWith(ROOM, 'host', 'socket-1');
    expect(presence.startPlayerGrace).toHaveBeenCalledWith(
      ROOM,
      'host',
      NOW + ROOM_PLAYER_GONE_GRACE_MS,
    );
    expect(presence.startHostGrace).toHaveBeenCalledWith(
      ROOM,
      NOW + ROOM_HOST_GONE_GRACE_MS,
    );
  });

  // The other socket may be one a crashed instance left behind, so the seat is
  // still given up, only not before that socket would have lapsed.
  it('counts from when the other socket would lapse if one is still open', async () => {
    const lastSeen = NOW - 10_000;
    presence.leave.mockResolvedValue(lastSeen);

    await gateway.handleDisconnect(socket('host'));

    expect(presence.startPlayerGrace).toHaveBeenCalledWith(
      ROOM,
      'host',
      lastSeen + ROOM_PRESENCE_STALE_MS + ROOM_PLAYER_GONE_GRACE_MS,
    );
    expect(presence.startHostGrace).toHaveBeenCalledWith(
      ROOM,
      lastSeen + ROOM_PRESENCE_STALE_MS + ROOM_HOST_GONE_GRACE_MS,
    );
  });

  it('calls both countdowns off when a socket that is still open heartbeats', async () => {
    presence.cancelPlayerGrace.mockResolvedValue(true);
    presence.clearHostAnnounced.mockResolvedValue(true);

    await gateway.handleHeartbeat(socket('host'));

    expect(presence.cancelPlayerGrace).toHaveBeenCalledWith(ROOM, 'host');
    expect(presence.cancelHostGrace).toHaveBeenCalledWith(ROOM);
    expect(emit).toHaveBeenCalledWith('hostReconnected', { roomId: ROOM });
  });

  it('does not call off the host countdown for a guest', async () => {
    presence.cancelPlayerGrace.mockResolvedValue(true);

    await gateway.handleHeartbeat(socket('guest'));

    expect(presence.cancelHostGrace).not.toHaveBeenCalled();
  });

  it('does not let a tab left open put back a player who gave up their seat', async () => {
    rooms.findPlayerInRoom.mockResolvedValue(null);

    await gateway.handleHeartbeat(socket('guest'));

    expect(presence.join).not.toHaveBeenCalled();
  });

  it('takes back the entry of a socket that closed while it was joining', async () => {
    presence.leave.mockResolvedValue(undefined);

    await gateway.handleJoinRoom(socket('guest', false), { roomId: ROOM });

    expect(presence.leave).toHaveBeenCalledWith(ROOM, 'guest', 'socket-1');
    expect(presence.startPlayerGrace).toHaveBeenCalled();
    expect(presence.cancelPlayerGrace).not.toHaveBeenCalled();
  });

  it('releases the seat of a player who is gone when the countdown ends', async () => {
    presence.claimForfeitedSeats.mockResolvedValue([
      { roomId: ROOM, userId: 'guest' },
    ]);

    await sweep();

    expect(roomService.releaseSeat).toHaveBeenCalledWith(ROOM, 'guest');
  });

  it('acts on neither countdown for somebody who is online when it ends', async () => {
    presence.onlineUserIds.mockResolvedValue(['host', 'guest']);
    presence.claimLapsedHostGraces.mockResolvedValue([ROOM]);
    presence.claimForfeitedSeats.mockResolvedValue([
      { roomId: ROOM, userId: 'guest' },
    ]);

    await sweep();

    expect(emit).not.toHaveBeenCalledWith('hostDisconnected', { roomId: ROOM });
    expect(roomService.releaseSeat).not.toHaveBeenCalled();
  });
});
