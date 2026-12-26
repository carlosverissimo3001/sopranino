import { DeezerClient } from './client';

describe('DeezerClient', () => {
  const api = { get: jest.fn() };
  const client = new DeezerClient(api as never);

  describe('the year a song came out', () => {
    it('is the one Deezer gives', async () => {
      api.get.mockResolvedValue({
        ok: true,
        body: { release_date: '1999-05-01' },
      });

      await expect(client.releaseYear(1)).resolves.toBe(1999);
    });

    // Deezer writes a date it does not have as zeros.
    it.each([{}, { release_date: '' }, { release_date: '0000-00-00' }])(
      'is left unknown for %j rather than made up',
      async (body) => {
        api.get.mockResolvedValue({ ok: true, body });

        await expect(client.releaseYear(1)).resolves.toBeUndefined();
      },
    );
  });
});
