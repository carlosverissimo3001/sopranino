import type { Request } from 'express';
import { clientAddress, clientAddressMiddleware } from './client-address';

const SECRET = 'a-long-shared-secret';
const PLAYER = '198.51.100.7';
const EDGE = '203.0.113.1';

const request = (headers: Record<string, string>) =>
  ({ get: (name: string) => headers[name] }) as unknown as Request;

describe('clientAddress', () => {
  it('takes the address the site vouches for', () => {
    const req = request({
      'x-client-address': PLAYER,
      'x-proxy-secret': SECRET,
      'x-real-ip': EDGE,
    });
    expect(clientAddress(req, SECRET)).toBe(PLAYER);
  });

  it.each([
    ['no secret', {}],
    ['a wrong secret', { 'x-proxy-secret': 'a-long-guessed-secret' }],
    ['a secret of another length', { 'x-proxy-secret': 'nope' }],
  ])('ignores a made-up address sent with %s', (_name, headers) => {
    const req = request({
      'x-client-address': PLAYER,
      'x-real-ip': EDGE,
      ...headers,
    });
    expect(clientAddress(req, SECRET)).toBe(EDGE);
  });

  it('believes nobody while no secret is set', () => {
    const req = request({
      'x-client-address': PLAYER,
      'x-proxy-secret': '',
      'x-real-ip': EDGE,
    });
    expect(clientAddress(req, '')).toBe(EDGE);
    expect(clientAddress(req, undefined)).toBe(EDGE);
  });

  it('leaves what Express worked out when no header holds an address', () => {
    const req = Object.assign(request({ 'x-real-ip': 'unknown' }), {
      ip: '127.0.0.1',
    });
    const next = jest.fn();

    clientAddressMiddleware(req, {} as never, next);

    expect(req.ip).toBe('127.0.0.1');
    expect(next).toHaveBeenCalled();
  });
});
