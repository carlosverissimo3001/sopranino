import { withClientAddress } from './client-address';

const SECRET = 'a-long-shared-secret';

describe('withClientAddress', () => {
  it('says whose request it is, over anything the browser claimed', () => {
    const headers = withClientAddress(
      new Headers({
        'x-vercel-forwarded-for': '198.51.100.7',
        'x-client-address': '203.0.113.9',
        cookie: 'session=1',
      }),
      SECRET,
    );

    expect(headers?.get('x-client-address')).toBe('198.51.100.7');
    expect(headers?.get('x-proxy-secret')).toBe(SECRET);
    expect(headers?.get('cookie')).toBe('session=1');
  });

  it('adds nothing until a secret is set', () => {
    const incoming = new Headers({ 'x-forwarded-for': '198.51.100.7' });
    expect(withClientAddress(incoming, '')).toBeNull();
  });
});
