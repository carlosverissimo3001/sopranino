import { Injectable } from '@nestjs/common';
import { PrismaService } from '@prisma/prisma.service';
import {
  MultiplayerRoom,
  RoomPlayer,
  RoomStatus,
  TrackSource,
  User,
  TrackGroup,
} from '@prisma/client';
import { CreateRoomDto } from '../dto/create-room.dto';
import { Transactional } from '@transaction/transactional.decorator';

const PLAYERS_INCLUDE = {
  trackGroup: { select: { name: true, type: true } },
  players: {
    include: {
      user: {
        select: { displayName: true, avatarUrl: true },
      },
    },
    orderBy: { joinedAt: 'asc' as const },
  },
};

export type RoomWithPlayers = MultiplayerRoom & {
  trackGroup: Pick<TrackGroup, 'name' | 'type'> | null;
  players: (RoomPlayer & {
    user: Pick<User, 'displayName' | 'avatarUrl'>;
  })[];
};

@Injectable()
export class RoomRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createRoom(room: CreateRoomDto): Promise<RoomWithPlayers> {
    return this.prisma.multiplayerRoom.create({
      data: {
        ...room,
        players: {
          create: { userId: room.hostId },
        },
      },
      include: PLAYERS_INCLUDE,
    });
  }

  /**
   * The rooms somebody is in that anyone is still looking at: filling up,
   * playing, or finished recently enough that its results are on a screen.
   */
  async findLiveRoomIdsForPlayer(
    userId: string,
    completedSince: Date,
  ): Promise<string[]> {
    const rooms = await this.prisma.multiplayerRoom.findMany({
      where: {
        players: { some: { userId } },
        OR: [
          { status: { in: [RoomStatus.WAITING, RoomStatus.PLAYING] } },
          {
            status: RoomStatus.COMPLETED,
            completedAt: { gte: completedSince },
          },
        ],
      },
      select: { id: true },
    });
    return rooms.map((room) => room.id);
  }

  async findFindableWaiting(limit: number): Promise<RoomWithPlayers[]> {
    return this.prisma.multiplayerRoom.findMany({
      where: { findable: true, status: RoomStatus.WAITING },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: PLAYERS_INCLUDE,
    });
  }

  /**
   * Rooms old enough that nobody is coming back, whatever their presence says.
   * Age alone does not settle it, so the caller checks who is still in them.
   */
  async findExpiryCandidates(
    waitingBefore: Date,
    playingBefore: Date,
  ): Promise<{ id: string }[]> {
    return this.prisma.multiplayerRoom.findMany({
      where: {
        OR: [
          { status: RoomStatus.WAITING, createdAt: { lt: waitingBefore } },
          { status: RoomStatus.PLAYING, createdAt: { lt: playingBefore } },
        ],
      },
      select: { id: true },
    });
  }

  async expireRooms(ids: string[]): Promise<number> {
    const { count } = await this.prisma.multiplayerRoom.updateMany({
      where: { id: { in: ids } },
      data: { status: RoomStatus.EXPIRED, completedAt: new Date() },
    });
    return count;
  }

  async findById(id: string): Promise<RoomWithPlayers | null> {
    return this.prisma.multiplayerRoom.findUnique({
      where: { id },
      include: PLAYERS_INCLUDE,
    });
  }

  async findByInviteCode(inviteCode: string): Promise<RoomWithPlayers | null> {
    return this.prisma.multiplayerRoom.findUnique({
      where: { inviteCode },
      include: PLAYERS_INCLUDE,
    });
  }

  async findPlayerInRoom(
    roomId: string,
    userId: string,
  ): Promise<RoomPlayer | null> {
    return this.prisma.roomPlayer.findUnique({
      where: { roomId_userId: { roomId, userId } },
    });
  }

  @Transactional()
  async claimSeat(
    roomId: string,
    userId: string,
    capacity: number,
  ): Promise<RoomPlayer | null> {
    await this.prisma
      .$queryRaw`SELECT id FROM multiplayer_rooms WHERE id = ${roomId} FOR UPDATE`;

    const taken = await this.prisma.roomPlayer.count({ where: { roomId } });
    if (taken >= capacity) {
      return null;
    }

    return this.prisma.roomPlayer.create({ data: { roomId, userId } });
  }

  async removePlayer(roomId: string, userId: string): Promise<void> {
    await this.prisma.roomPlayer.delete({
      where: { roomId_userId: { roomId, userId } },
    });
  }

  async setLeftEarly(
    roomId: string,
    userIds: string[],
    leftEarly: boolean,
  ): Promise<void> {
    await this.prisma.roomPlayer.updateMany({
      where: { roomId, userId: { in: userIds } },
      data: { leftEarly },
    });
  }

  async updateStatus(
    roomId: string,
    status: RoomStatus,
    extra?: {
      completedAt?: Date;
      finishDeadline?: Date | null;
      endedByHost?: boolean;
    },
  ): Promise<RoomWithPlayers> {
    return this.prisma.multiplayerRoom.update({
      where: { id: roomId },
      data: { status, ...extra },
      include: PLAYERS_INCLUDE,
    });
  }

  /**
   * Takes a room from the lobby into its game. False when it was no longer
   * waiting: picking the songs takes seconds, long enough for a second click
   * to have started it, or for the host to have left.
   */
  async startIfWaiting(roomId: string, trackIds: string[]): Promise<boolean> {
    const { count } = await this.prisma.multiplayerRoom.updateMany({
      where: { id: roomId, status: RoomStatus.WAITING },
      data: { status: RoomStatus.PLAYING, startedAt: new Date(), trackIds },
    });
    return count === 1;
  }

  async addToPlayerScore(playerId: string, score: number): Promise<void> {
    await this.prisma.roomPlayer.update({
      where: { id: playerId },
      data: { totalScore: { increment: score } },
    });
  }

  async setTrackSource(
    roomId: string,
    {
      trackSource,
      trackGroupId,
    }: { trackSource: TrackSource; trackGroupId: string | null },
  ): Promise<RoomWithPlayers> {
    return this.prisma.multiplayerRoom.update({
      where: { id: roomId },
      data: { trackSource, trackGroupId },
      include: PLAYERS_INCLUDE,
    });
  }

  async updateSettings(
    roomId: string,
    settings: {
      name?: string;
      findable?: boolean;
      roundCount?: number;
      maxPlayers?: number;
      chatEnabled?: boolean;
    },
  ): Promise<RoomWithPlayers> {
    return this.prisma.multiplayerRoom.update({
      where: { id: roomId },
      data: settings,
      include: PLAYERS_INCLUDE,
    });
  }

  /** False for a room whose host closed the chat, or one that is gone. */
  async isChatEnabled(roomId: string): Promise<boolean> {
    const room = await this.prisma.multiplayerRoom.findUnique({
      where: { id: roomId },
      select: { chatEnabled: true },
    });
    return room?.chatEnabled ?? false;
  }

  async inviteCodeExists(code: string): Promise<boolean> {
    const room = await this.prisma.multiplayerRoom.findUnique({
      where: { inviteCode: code },
      select: { id: true },
    });
    return !!room;
  }
}
