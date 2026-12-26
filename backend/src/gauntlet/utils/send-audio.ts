import type { Request, Response } from 'express';
import type { Clip } from './trim-clip';

/**
 * Safari plays an <audio> element only from a server that answers for a part
 * of the file, so a range is honoured even though the file is small.
 */
export function sendAudio(
  req: Request,
  res: Response,
  { contentType, audio }: Clip,
): void {
  res.set({
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    // The player's own browser may keep it, and nothing on the way there.
    'Cache-Control': 'private, max-age=600',
  });

  const ranges = req.range(audio.length);
  if (ranges === -1) {
    res.status(416).set('Content-Range', `bytes */${audio.length}`).end();
    return;
  }
  // Several ranges at once may be answered with the whole file.
  if (Array.isArray(ranges) && ranges.type === 'bytes' && ranges.length === 1) {
    const [{ start, end }] = ranges;
    res
      .status(206)
      .set('Content-Range', `bytes ${start}-${end}/${audio.length}`)
      .send(audio.subarray(start, end + 1));
    return;
  }
  res.send(audio);
}
