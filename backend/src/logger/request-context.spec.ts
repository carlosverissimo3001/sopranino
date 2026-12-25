import type { Request, Response } from 'express';
import { AppLoggerService } from './logger.service';
import { requestIdMiddleware, requestTag } from './request-context';

/** Runs `inside` as a request carrying this header, returning the id it was given. */
function serve(incoming: string | undefined, inside: () => void): string {
  const setHeader = jest.fn();
  requestIdMiddleware(
    { get: () => incoming } as unknown as Request,
    { setHeader } as unknown as Response,
    inside,
  );
  expect(setHeader).toHaveBeenCalledWith('x-request-id', expect.any(String));
  return (setHeader.mock.calls as [string, string][])[0][1];
}

describe('request ids', () => {
  afterEach(() => jest.restoreAllMocks());

  it("keeps the caller's id when it is safe to write in a log", () => {
    expect(serve('edge.abc_123-X', () => undefined)).toBe('edge.abc_123-X');
  });

  it.each([
    ['nothing', undefined],
    ['an empty id', ''],
    ['a line break', 'abc\n[AuthService] forged line'],
    ['a trailing line break', 'abc\n'],
    ['brackets and spaces', 'x] [AuthService] forged'],
    ['a colour code', '\u001b[31mred'],
    ['an id too long to be one', 'a'.repeat(65)],
  ])('makes its own when sent %s', (_case, incoming) => {
    const id = serve(incoming, () => undefined);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('puts the id on every line of its own request, however they overlap', async () => {
    const lines: string[] = [];
    jest.spyOn(console, 'log').mockImplementation((line: string) => {
      lines.push(line);
    });
    const logger = new AppLoggerService().child('Songs');
    const work: Promise<void>[] = [];
    const request = (id: string) =>
      serve(id, () => {
        work.push(
          (async () => {
            logger.log(`${id} starts`);
            await new Promise((resolve) => setImmediate(resolve));
            logger.log(`${id} ends`);
          })(),
        );
      });

    request('one');
    request('two');
    await Promise.all(work);

    expect(lines).toEqual([
      '[req:one] [Songs] one starts',
      '[req:two] [Songs] two starts',
      '[req:one] [Songs] one ends',
      '[req:two] [Songs] two ends',
    ]);
  });

  it('leaves a line written outside any request as it was', () => {
    expect(requestTag()).toBe('');
  });
});
