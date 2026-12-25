import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { AppLoggerService } from '../logger/logger.service';

/**
 * Stated rather than left to pg, whose defaults are ten connections, an endless
 * wait for a free one and no limit on a query. With those, a few slow requests
 * leave every other one hanging instead of failing.
 *
 * A deploy runs two instances for a moment, so two of these have to fit in
 * Postgres's own limit, which is 100 unless it was raised.
 */
const POOL_LIMITS = {
  max: 20,
  connectionTimeoutMillis: 5_000,
  statement_timeout: 30_000,
};

@Injectable()
export class PrismaService
  extends PrismaClient<Prisma.PrismaClientOptions, 'error'>
  implements OnModuleInit
{
  private pool: Pool;

  constructor(
    private configService: ConfigService,
    appLogger: AppLoggerService,
  ) {
    const connectionString = configService.get<string>('DATABASE_URL');
    if (!connectionString) {
      throw new Error('DATABASE_URL is not defined');
    }

    const pool = new Pool({ connectionString, ...POOL_LIMITS });
    // Cast needed: @prisma/adapter-pg bundles its own @types/pg which can
    // drift from the project-level @types/pg, causing a TS error on CI.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const adapter = new PrismaPg(pool as any);

    super({
      adapter,
      log:
        process.env.NODE_ENV === 'development'
          ? ['query', 'warn', { emit: 'event', level: 'error' }]
          : [{ emit: 'event', level: 'error' }],
    });

    // Prisma would print these itself, with nothing to say whose they are.
    const logger = appLogger.child(PrismaService.name);
    this.$on('error', (event) => logger.error(event.message));

    this.pool = pool;
  }

  async onModuleInit() {
    await this.$connect();
  }

  /**
   * One round trip on the pool the app itself uses, so a pool with nothing left
   * to give counts as down. A connection that does not answer in time is thrown
   * away rather than handed back.
   */
  async ping(timeoutMs: number): Promise<void> {
    // `pg` takes the timeout per query, but its types do not list it, and only
    // a variable gets past the check for unknown keys.
    const query = { text: 'SELECT 1', query_timeout: timeoutMs };
    await this.pool.query(query);
  }

  /**
   * Called by AppModule once nothing is left that could query. Not a destroy
   * hook: Nest runs those while requests are still being served.
   */
  async close(): Promise<void> {
    await this.$disconnect();
    await this.pool.end();
  }
}
