import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { GAUNTLET_CLEANUP_QUEUE, JOB_OPTIONS_WITH_BACKOFF } from '../consts';
import { GauntletConsumer } from './consumers/gauntlet.consumer';
import { GauntletController } from './controllers/gauntlet.controller';
import { GauntletService } from './services/gauntlet.service';
import { GauntletClipService } from './services/gauntlet-clip.service';
import { GauntletRunRepository } from './repositories/gauntlet-run.repository';
import { AuthModule } from '../auth/auth.module';
import { PlaylistModule } from '../playlist/playlist.module';
import { PoolModule } from '../pool/pool.module';
import { TrackGroupModule } from '../track-group/track-group.module';
import { TrackModule } from '../track/track.module';

@Module({
  imports: [
    AuthModule,
    PlaylistModule,
    PoolModule,
    TrackGroupModule,
    TrackModule,
    BullModule.registerQueue({
      name: GAUNTLET_CLEANUP_QUEUE,
      defaultJobOptions: JOB_OPTIONS_WITH_BACKOFF,
    }),
  ],
  controllers: [GauntletController],
  providers: [
    GauntletService,
    GauntletClipService,
    GauntletRunRepository,
    GauntletConsumer,
  ],
  exports: [GauntletService],
})
export class GauntletModule {}
