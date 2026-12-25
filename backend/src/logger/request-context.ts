import { AsyncLocalStorage } from 'async_hooks';
import { randomUUID } from 'crypto';
import type { NextFunction, Request, Response } from 'express';

export const REQUEST_ID_HEADER = 'x-request-id';

// Anyone can send this header and it is copied into every line, so it is held
// to characters that cannot forge a line or a tag, and to a length worth reading.
const SAFE_REQUEST_ID = /^[\w.-]{1,64}$/;

const requestStorage = new AsyncLocalStorage<{ requestId: string }>();

/**
 * Gives the request an id, the caller's own when it sent a usable one, so a
 * player's report or a proxy's log can be matched to the lines written here.
 */
export function requestIdMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const incoming = req.get(REQUEST_ID_HEADER);
  const requestId =
    incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();

  res.setHeader(REQUEST_ID_HEADER, requestId);
  requestStorage.run({ requestId }, next);
}

/** What a log line starts with: the request it belongs to, or nothing. */
export function requestTag(): string {
  const requestId = requestStorage.getStore()?.requestId;
  return requestId ? `[req:${requestId}] ` : '';
}
