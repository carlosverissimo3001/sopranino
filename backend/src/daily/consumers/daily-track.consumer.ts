import { OnModuleInit } from '@nestjs/common';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Job, Queue } from 'bullmq';
import {
  DAILY_TRACK_QUEUE,
  FILL_DAILY_TRACK_JOB,
  JobNames,
} from '../../consts';
import { DAILY_TRACK_FILL_CRON } from '../consts';
import { DailyTrackService } from '../services/daily-track.service';
import { AppLoggerService } from '../../logger/logger.service';

@Processor(DAILY_TRACK_QUEUE)
export class DailyTrackConsumer extends WorkerHost implements OnModuleInit {
  private readonly logger: AppLoggerService;

  constructor(
    @InjectQueue(DAILY_TRACK_QUEUE) private readonly queue: Queue,
    private readonly dailyTrackService: DailyTrackService,
    appLogger: AppLoggerService,
  ) {
    super();
    this.logger = appLogger.child(DailyTrackConsumer.name);
  }

  async onModuleInit() {
    await this.dropOldSchedules();
    await this.queue.add(
      FILL_DAILY_TRACK_JOB,
      {},
      {
        repeat: { pattern: DAILY_TRACK_FILL_CRON },
        jobId: FILL_DAILY_TRACK_JOB,
      },
    );

    // A first deploy, or hours the job missed: today has to exist before
    // anyone asks for it, and the answer is the same whichever instance wins.
    void this.dailyTrackService
      .fillAhead()
      .catch((error: Error) =>
        this.logger.error(`Daily fill failed: ${error.message}`),
      );
  }

  /** A repeat lives in Redis under its own times, so new ones do not replace it. */
  private async dropOldSchedules(): Promise<void> {
    for (const schedule of await this.queue.getJobSchedulers()) {
      if (schedule.pattern !== DAILY_TRACK_FILL_CRON) {
        await this.queue.removeJobScheduler(schedule.key);
      }
    }
  }

  async process(job: Job<Record<string, never>, void, string>): Promise<void> {
    const jobName = job.name as JobNames;

    switch (jobName) {
      case FILL_DAILY_TRACK_JOB:
        await this.dailyTrackService.fillAhead();
        break;

      default:
        this.logger.warn(`Unknown job name: ${jobName}`);
    }
  }
}
