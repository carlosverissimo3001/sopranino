/** Read by the API's rate limits. The names have to match the backend's. */
const CLIENT_ADDRESS_HEADER = 'x-client-address';
const PROXY_SECRET_HEADER = 'x-proxy-secret';

/**
 * The headers an API call leaves here with, saying whose it is. Everything
 * through the site reaches the API from the same few servers, so without this
 * one busy player would use up the limit of everyone else. Null when there is
 * nothing to vouch for: no secret is set, or the host did not say.
 */
export function withClientAddress(
  incoming: Headers,
  secret = process.env.PROXY_SECRET,
): Headers | null {
  // Vercel writes both itself, over whatever the browser sent.
  const address = (
    incoming.get('x-vercel-forwarded-for') ?? incoming.get('x-forwarded-for')
  )
    ?.split(',')[0]
    .trim();
  if (!secret || !address) return null;

  const headers = new Headers(incoming);
  headers.set(CLIENT_ADDRESS_HEADER, address);
  headers.set(PROXY_SECRET_HEADER, secret);
  return headers;
}
