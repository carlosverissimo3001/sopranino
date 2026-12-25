import { Injectable, LoggerService as NestLoggerService } from '@nestjs/common';
import { requestTag } from './request-context';

/**
 * Global application logger. Inject anywhere; pass context (e.g. service name) for tagged logs.
 * Lines written while a request is being served start with that request's id.
 * Central place to add structured logging (e.g. Pino) or transports later.
 */
@Injectable()
export class AppLoggerService implements NestLoggerService {
  /**
   * Create a child logger with a fixed context (e.g. class name).
   * Use in services: private readonly logger = this.appLogger.child(MyService.name);
   */
  child(context: string): AppLoggerService {
    return new ChildLogger(this, context);
  }

  log(message: string, ...optionalParams: unknown[]): void {
    console.log(`${requestTag()}${message}`, ...optionalParams);
  }

  error(message: string, ...optionalParams: unknown[]): void {
    console.error(`${requestTag()}${message}`, ...optionalParams);
  }

  warn(message: string, ...optionalParams: unknown[]): void {
    console.warn(`${requestTag()}${message}`, ...optionalParams);
  }

  debug?(message: string, ...optionalParams: unknown[]): void {
    if (process.env.NODE_ENV !== 'production') {
      console.debug(`${requestTag()}${message}`, ...optionalParams);
    }
  }

  verbose?(message: string, ...optionalParams: unknown[]): void {
    if (process.env.NODE_ENV !== 'production') {
      console.log(`${requestTag()}[verbose] ${message}`, ...optionalParams);
    }
  }
}

/**
 * Child logger that prefixes all messages with a context tag.
 */
class ChildLogger extends AppLoggerService {
  constructor(
    private readonly parent: AppLoggerService,
    private readonly context: string,
  ) {
    super();
  }

  private format(
    message: string,
    ...optionalParams: unknown[]
  ): [string, ...unknown[]] {
    return [`[${this.context}] ${message}`, ...optionalParams];
  }

  log(message: string, ...optionalParams: unknown[]): void {
    this.parent.log(...this.format(message, ...optionalParams));
  }

  error(message: string, ...optionalParams: unknown[]): void {
    this.parent.error(...this.format(message, ...optionalParams));
  }

  warn(message: string, ...optionalParams: unknown[]): void {
    this.parent.warn(...this.format(message, ...optionalParams));
  }

  debug?(message: string, ...optionalParams: unknown[]): void {
    this.parent.debug?.(...this.format(message, ...optionalParams));
  }

  verbose?(message: string, ...optionalParams: unknown[]): void {
    this.parent.verbose?.(...this.format(message, ...optionalParams));
  }

  override child(context: string): AppLoggerService {
    return new ChildLogger(this.parent, `${this.context}:${context}`);
  }
}
