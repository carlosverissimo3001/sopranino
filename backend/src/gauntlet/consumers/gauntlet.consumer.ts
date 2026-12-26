import { OnModuleInit } from '@nestjs/common';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Job, Queue } from 'bullmq';
import {
  END_ABANDONED_RUNS_JOB,
  GAUNTLET_CLEANUP_QUEUE,
  JobNames,
} from '../../consts';
import { AppLoggerService } from '../../logger/logger.service';
import { GauntletService } from '../services/gauntlet.service';

@Processor(GAUNTLET_CLEANUP_QUEUE)
export class GauntletConsumer extends WorkerHost implements OnModuleInit {
  private readonly logger: AppLoggerService;

  constructor(
    @InjectQueue(GAUNTLET_CLEANUP_QUEUE) private readonly queue: Queue,
    private readonly gauntletService: GauntletService,
    appLogger: AppLoggerService,
  ) {
    super();
    this.logger = appLogger.child(GauntletConsumer.name);
  }

  async onModuleInit() {
    await this.queue.add(
      END_ABANDONED_RUNS_JOB,
      {},
      {
        repeat: { pattern: '* * * * *' }, // Every minute
        jobId: END_ABANDONED_RUNS_JOB,
      },
    );
  }

  async process(job: Job<Record<string, never>, void, string>): Promise<void> {
    const jobName = job.name as JobNames;

    switch (jobName) {
      case END_ABANDONED_RUNS_JOB:
        await this.gauntletService.endAbandonedRuns();
        break;

      default:
        this.logger.warn(`Unknown job name: ${jobName}`);
    }
  }
}
