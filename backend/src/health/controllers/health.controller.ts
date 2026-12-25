import { Controller, Get, Header, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import { HealthReport, HealthService } from '../services/health.service';

/**
 * Asked by machines, never by the app: no session, no rate limit, and out of
 * the generated client.
 */
@ApiExcludeController()
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  /** For an uptime monitor: whether players can play. */
  @Get()
  @Header('Cache-Control', 'no-store')
  async check(
    @Res({ passthrough: true }) res: Response,
  ): Promise<HealthReport & { status: 'ok' | 'error' }> {
    const report = await this.health.check();
    const ok = report.postgres === 'up' && report.redis === 'up';
    res.status(ok ? 200 : 503);
    return { status: ok ? 'ok' : 'error', ...report };
  }

  /**
   * For the host, which restarts an instance that keeps failing its check. A
   * restart cannot bring Postgres or Redis back, and the app cannot start
   * without them, so counting them here would turn their outage into a crash
   * loop that outlasts it. A new deploy is still held to both: it only starts
   * listening once it has reached them.
   */
  @Get('live')
  @Header('Cache-Control', 'no-store')
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }
}
