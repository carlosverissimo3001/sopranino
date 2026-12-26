import { Controller, Get, INestApplication, Req, Res } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Request, Response } from 'express';
import { sendAudio } from './send-audio';

@Controller('clip')
class ClipController {
  @Get()
  clip(@Req() req: Request, @Res() res: Response): void {
    sendAudio(req, res, {
      contentType: 'audio/mpeg',
      audio: Buffer.from('0123456789'),
    });
  }
}

// Safari plays an <audio> element only from a server that answers for a range.
describe('sendAudio', () => {
  let app: INestApplication;
  let url: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ClipController],
    }).compile();
    app = module.createNestApplication();
    await app.listen(0, '127.0.0.1');
    url = `${await app.getUrl()}/clip`;
  });
  afterAll(() => app.close());

  const get = (range?: string) =>
    fetch(url, { headers: range ? { range } : {} });

  it('sends the whole clip, for this browser alone to keep', async () => {
    const response = await get();

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('audio/mpeg');
    expect(response.headers.get('accept-ranges')).toBe('bytes');
    expect(response.headers.get('cache-control')).toMatch(/^private,/);
    expect(await response.text()).toBe('0123456789');
  });

  it.each([
    ['bytes=0-1', '01', 'bytes 0-1/10'],
    ['bytes=4-', '456789', 'bytes 4-9/10'],
    ['bytes=-3', '789', 'bytes 7-9/10'],
  ])('answers %s with that part', async (range, body, contentRange) => {
    const response = await get(range);

    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe(contentRange);
    expect(await response.text()).toBe(body);
  });

  it('refuses a range past the end', async () => {
    const response = await get('bytes=10-');

    expect(response.status).toBe(416);
    expect(response.headers.get('content-range')).toBe('bytes */10');
  });
});
