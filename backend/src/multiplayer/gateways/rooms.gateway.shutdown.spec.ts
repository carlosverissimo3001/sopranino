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

describe('RoomsGateway shutdown', () => {
  it('waits for the players it is dropping to be written down', async () => {
    let finishLeaving = () => {};
    const presence = {
      leave: () =>
        new Promise<void>((resolve) => {
          finishLeaving = resolve;
        }),
      onlineUserIds: jest.fn().mockResolvedValue([]),
      startPlayerGrace: jest.fn(),
    };
    const module = await Test.createTestingModule({
      providers: [
        RoomsGateway,
        { provide: SessionService, useValue: {} },
        { provide: AuthService, useValue: {} },
        {
          provide: RoomRepository,
          useValue: { findById: jest.fn().mockResolvedValue(null) },
        },
        { provide: RoomPresenceService, useValue: presence },
        { provide: MultiplayerGameService, useValue: {} },
        { provide: RoomService, useValue: { listOpenRooms: jest.fn() } },
        { provide: ChatService, useValue: {} },
        { provide: ModerationService, useValue: {} },
        { provide: ConfigService, useValue: { get: () => undefined } },
      ],
    }).compile();
    const gateway = module.get(RoomsGateway);
    (gateway as unknown as { server: unknown }).server = {
      to: () => ({ emit: jest.fn() }),
    };

    void gateway.handleDisconnect({
      id: 'socket-1',
      data: { userId: 'user-1', roomIds: new Set(['room-1']) },
    } as never);
    let closed = false;
    const shutdown = gateway.onApplicationShutdown().then(() => {
      closed = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(closed).toBe(false);

    finishLeaving();
    await shutdown;
    expect(presence.startPlayerGrace).toHaveBeenCalledWith(
      'room-1',
      'user-1',
      expect.any(Number),
    );
  });
});
