import { ConsoleLogger } from '@nestjs/common';
import { requestTag } from './request-context';

/**
 * Nest writes some lines itself, the stack behind an unhandled 500 among them,
 * and those never pass through AppLoggerService. They keep their own format
 * and gain the request id.
 */
export class NestLogger extends ConsoleLogger {
  protected override formatContext(context: string): string {
    return `${requestTag()}${super.formatContext(context)}`;
  }
}
