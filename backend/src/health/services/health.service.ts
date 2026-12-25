import { Injectable } from '@nestjs/common';
import { PrismaService } from '@prisma/prisma.service';
import { RedisService } from '@redis/redis.service';
import { HEALTH_TIMEOUT_MS } from '../../consts';
import { AppLoggerService } from '../../logger/logger.service';

export type DependencyState = 'up' | 'down';

export interface HealthReport {
  postgres: DependencyState;
  redis: DependencyState;
}

type Dependency = keyof HealthReport;

@Injectable()
export class HealthService {
  private readonly logger: AppLoggerService;

  /**
   * Probes with no answer yet. A hung one is waited on again rather than sent
   * again, so checking often during an outage cannot use the pool up.
   */
  private readonly pending = new Map<Dependency, Promise<void>>();

  /** So an outage is logged when it starts and ends, not at every check. */
  private readonly lastState = new Map<Dependency, DependencyState>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    appLogger: AppLoggerService,
  ) {
    this.logger = appLogger.child(HealthService.name);
  }

  async check(): Promise<HealthReport> {
    const [postgres, redis] = await Promise.all([
      this.stateOf('postgres', () => this.prisma.ping(HEALTH_TIMEOUT_MS)),
      this.stateOf('redis', async () => {
        await this.redis.getClient().ping();
      }),
    ]);
    return { postgres, redis };
  }

  private async stateOf(
    name: Dependency,
    probe: () => Promise<void>,
  ): Promise<DependencyState> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`no answer in ${HEALTH_TIMEOUT_MS} ms`)),
        HEALTH_TIMEOUT_MS,
      );
    });

    try {
      await Promise.race([this.probeOnce(name, probe), timeout]);
      this.record(name, 'up');
      return 'up';
    } catch (err) {
      // The reason stays in the log: this is a public page, and a connection
      // error names the host it could not reach.
      this.record(name, 'down', err);
      return 'down';
    } finally {
      clearTimeout(timer);
    }
  }

  private probeOnce(
    name: Dependency,
    probe: () => Promise<void>,
  ): Promise<void> {
    const running = this.pending.get(name);
    if (running) {
      return running;
    }
    const started = probe().finally(() => this.pending.delete(name));
    this.pending.set(name, started);
    return started;
  }

  private record(
    name: Dependency,
    state: DependencyState,
    reason?: unknown,
  ): void {
    const previous = this.lastState.get(name) ?? 'up';
    this.lastState.set(name, state);
    if (state === previous) {
      return;
    }
    if (state === 'up') {
      this.logger.log(`${name} is answering again`);
    } else {
      this.logger.error(`${name} is not answering`, reason);
    }
  }
}
