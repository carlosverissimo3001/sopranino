import { timingSafeEqual } from 'crypto';
import { isIP } from 'net';
import type { NextFunction, Request, Response } from 'express';

/** Set by the site's proxy on every call it passes on. */
export const CLIENT_ADDRESS_HEADER = 'x-client-address';
export const PROXY_SECRET_HEADER = 'x-proxy-secret';

/** Set by the host's own edge: whoever opened the connection to it. */
const EDGE_ADDRESS_HEADER = 'x-real-ip';

/**
 * Whose request this is, for the limits that count by address. Express cannot
 * tell: the last hop is the host's own proxy, the same few for every player, so
 * `req.ip` had all of them spending from one allowance.
 */
export function clientAddress(
  req: Pick<Request, 'get'>,
  secret = process.env.PROXY_SECRET,
): string | undefined {
  // Through the site the edge only sees the site's servers, so the site says
  // who is asking. Anyone can send the header; only the site knows the secret.
  const claimed = req.get(CLIENT_ADDRESS_HEADER);
  if (claimed && secret && matches(req.get(PROXY_SECRET_HEADER), secret)) {
    return valid(claimed);
  }
  return valid(req.get(EDGE_ADDRESS_HEADER));
}

/** Makes `req.ip` that address, which is what the throttler reads. */
export function clientAddressMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const address = clientAddress(req);
  if (address) {
    Object.defineProperty(req, 'ip', { value: address, configurable: true });
  }
  next();
}

function valid(address: string | undefined): string | undefined {
  const trimmed = address?.trim();
  return trimmed && isIP(trimmed) ? trimmed : undefined;
}

function matches(given: string | undefined, secret: string): boolean {
  const a = Buffer.from(given ?? '');
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}
