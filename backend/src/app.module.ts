import { InboundModule } from './inbound/inbound.module';
import { FeedbackModule } from './feedback/feedback.module';
import {
  BeforeApplicationShutdown,
  Inject,
  Module,
  OnApplicationShutdown,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { Server } from 'http';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { LoggerModule } from './logger/logger.module';
import { PrismaModule } from './prisma/prisma.module';
import { PrismaService } from './prisma/prisma.service';
import { PRISMA_CLIENT_INTERNAL } from './prisma/prisma.constants';
import { TransactionModule } from './transaction/transaction.module';
import { DeezerModule } from './deezer/deezer.module';
import { RedisModule } from './redis/redis.module';
import { RedisService } from './redis/redis.service';
import { HealthModule } from './health/health.module';
import { EmailModule } from './email/email.module';
import { AuthModule } from './auth/auth.module';
import { PlaylistModule } from './playlist/playlist.module';
import { SearchModule } from './search/search.module';
import { GameModule } from './game/game.module';
import { SpotifyModule } from './spotify/spotify.module';
import { AdminModule } from './admin/admin.module';
import { StreakModule } from './streak/streak.module';
import { ThrottleModule } from './throttle/throttle.module';
import { MultiplayerModule } from './multiplayer/multiplayer.module';
import { UserPreferencesModule } from './user-preferences/user-preferences.module';
import { UserAvatarModule } from './user-avatar/user-avatar.module';
import { GauntletModule } from './gauntlet/gauntlet.module';
import { MeStatusModule } from './me-status/me-status.module';
import { RecapModule } from './recap/recap.module';
import { DemoModule } from './demo/demo.module';
import { ChartModule } from './chart/chart.module';
import { EventModule } from './event/event.module';
import { TrackGroupModule } from './track-group/track-group.module';
import { PlaylistImportModule } from './playlist-import/playlist-import.module';
import { BullModule } from '@nestjs/bullmq';
import {
  GAME_CLEANUP_QUEUE,
  JOB_OPTIONS_WITH_BACKOFF,
  SHUTDOWN_DEADLINE_MS,
} from './consts';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    EventEmitterModule.forRoot(),
    LoggerModule,
    PrismaModule,
    TransactionModule,
    RedisModule,
    DeezerModule,
    EmailModule,
    ThrottleModule,
    AuthModule,
    PlaylistModule,
    GameModule,
    SearchModule,
    SpotifyModule,
    AdminModule,
    StreakModule,
    MultiplayerModule,
    UserPreferencesModule,
    UserAvatarModule,
    GauntletModule,
    MeStatusModule,
    RecapModule,
    DemoModule,
    ChartModule,
    EventModule,
    TrackGroupModule,
    PlaylistImportModule,
    FeedbackModule,
    InboundModule,
    HealthModule,
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: {
          url: config.get<string>('REDIS_URL'),
        },
      }),
    }),
    BullModule.registerQueue({
      name: GAME_CLEANUP_QUEUE,
      defaultJobOptions: JOB_OPTIONS_WITH_BACKOFF,
    }),
  ],
})
export class AppModule
  implements BeforeApplicationShutdown, OnApplicationShutdown
{
  constructor(
    private readonly httpAdapterHost: HttpAdapterHost,
    private readonly redis: RedisService,
    @Inject(PRISMA_CLIENT_INTERNAL) private readonly prisma: PrismaService,
  ) {}

  /** Runs just before Nest stops the server and waits for open requests. */
  beforeApplicationShutdown(signal?: string): void {
    // A connection whose request has just finished would otherwise be kept
    // open for another one, and the server waits for it. Zero means forever.
    const server = this.httpAdapterHost.httpAdapter.getHttpServer() as Server;
    server.keepAliveTimeout = 1;

    // Only for a real signal: a test or a script that closes the app carries on.
    if (signal) {
      setTimeout(() => {
        console.error('Shutdown did not finish in time, exiting anyway');
        process.exit(1);
      }, SHUTDOWN_DEADLINE_MS).unref();
    }
  }

  /**
   * Nest calls these hooks from the furthest module inwards, so the root is
   * last: requests are answered, sockets gone, workers and queues closed. Only
   * then is nobody left to need Redis or Postgres.
   */
  async onApplicationShutdown(): Promise<void> {
    await Promise.all([this.redis.close(), this.prisma.close()]);
  }
}
