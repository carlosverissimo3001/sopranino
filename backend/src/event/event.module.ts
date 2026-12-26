import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { PrismaModule } from '@prisma/prisma.module';
import { EVENT_SETS_QUEUE, JOB_OPTIONS_WITH_BACKOFF } from '../consts';
import { PlaylistImportModule } from '../playlist-import/playlist-import.module';
import { TrackGroupModule } from '../track-group/track-group.module';
import { EventSetConsumer } from './consumers/event-set.consumer';
import { EventSetRepository } from './repositories/event-set.repository';
import { EventSetService } from './services/event-set.service';

@Module({
  imports: [
    PrismaModule,
    PlaylistImportModule,
    TrackGroupModule,
    BullModule.registerQueue({
      name: EVENT_SETS_QUEUE,
      defaultJobOptions: JOB_OPTIONS_WITH_BACKOFF,
    }),
  ],
  providers: [EventSetService, EventSetRepository, EventSetConsumer],
})
export class EventModule {}
