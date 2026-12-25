import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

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
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private pool: Pool;
  private poolEnded = false;

  constructor(private configService: ConfigService) {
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
          ? ['query', 'error', 'warn']
          : ['error'],
    });

    this.pool = pool;
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
    if (!this.poolEnded) {
      this.poolEnded = true;
      await this.pool.end();
    }
  }
}
