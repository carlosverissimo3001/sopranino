import { OnModuleInit } from '@nestjs/common';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Job, Queue } from 'bullmq';
import { EVENT_SETS_QUEUE, FILL_EVENT_SETS_JOB, JobNames } from '../../consts';
import { AppLoggerService } from '../../logger/logger.service';
import { EVENT_FILL_CRON, EVENT_FILL_TZ } from '../event.constants';
import { EventSetService } from '../services/event-set.service';

@Processor(EVENT_SETS_QUEUE)
export class EventSetConsumer extends WorkerHost implements OnModuleInit {
  private readonly logger: AppLoggerService;

  constructor(
    @InjectQueue(EVENT_SETS_QUEUE) private readonly queue: Queue,
    private readonly eventSets: EventSetService,
    appLogger: AppLoggerService,
  ) {
    super();
    this.logger = appLogger.child(EventSetConsumer.name);
  }

  async onModuleInit() {
    await this.queue.add(
      FILL_EVENT_SETS_JOB,
      {},
      {
        repeat: { pattern: EVENT_FILL_CRON, tz: EVENT_FILL_TZ },
        jobId: FILL_EVENT_SETS_JOB,
      },
    );
    // And now: a release is how a new event arrives, and its first day may be
    // today. Queued rather than awaited, so a slow Deezer cannot hold the boot.
    await this.queue.add(FILL_EVENT_SETS_JOB, {});
  }

  async process(job: Job<Record<string, never>, void, string>): Promise<void> {
    const jobName = job.name as JobNames;

    switch (jobName) {
      case FILL_EVENT_SETS_JOB:
        await this.eventSets.fillCurrent();
        break;

      default:
        this.logger.warn(`Unknown job name: ${jobName}`);
    }
  }
}
