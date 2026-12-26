import { snippetFrames } from './snippet-frames';
import type { Clip } from './trim-clip';

const SAMPLES_PER_FRAME = 1024;
const SAMPLE_RATES = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025,
  8000,
];
const AAC_LC = 2;
const ADTS_HEADER_BYTES = 7;
/** A silent frame has next to nothing to store: 12 bytes against some 800. */
const AUDIBLE_SHARE_OF_MEDIAN = 0.2;

/** The contents of a nested box, or null when the file has no such box. */
function findBox(file: Buffer, path: string[]): Buffer | null {
  let within = file;
  for (const name of path) {
    let found: Buffer | null = null;
    for (let at = 0; at + 8 <= within.length;) {
      const size = within.readUInt32BE(at);
      if (within.toString('latin1', at + 4, at + 8) === name) {
        found = within.subarray(at + 8, size ? at + size : undefined);
        break;
      }
      // 0 runs to the end of the file, and 1 is a box too big for a preview.
      if (size < 8) {
        break;
      }
      at += size;
    }
    if (!found) {
      return null;
    }
    within = found;
  }
  return within;
}

/** The two bytes that say how the AAC was encoded, from inside `esds`. */
function readAudioConfig(stsd: Buffer): number | null {
  const esds = stsd.indexOf('esds', 0, 'latin1');
  // Tag 5 holds them, after a length padded out with 0x80 bytes.
  let at = esds < 0 ? -1 : stsd.indexOf(Buffer.from([0x40]), esds + 8);
  at = at < 0 ? -1 : stsd.indexOf(5, at + 13);
  if (at < 0) {
    return null;
  }
  at++;
  while (stsd[at] & 0x80) {
    at++;
  }
  return stsd.readUInt16BE(at + 1);
}

/** Where every frame sits: the file groups them in chunks and lists both. */
function readFrames(
  file: Buffer,
  { stsz, stsc, stco }: { stsz: Buffer; stsc: Buffer; stco: Buffer },
): Buffer[] {
  const fixedSize = stsz.readUInt32BE(4);
  const total = stsz.readUInt32BE(8);
  const chunks = stco.readUInt32BE(4);
  const groups = stsc.readUInt32BE(4);
  const frames: Buffer[] = [];

  let group = 0;
  for (let chunk = 0; chunk < chunks && frames.length < total; chunk++) {
    // A group runs until the chunk the next one starts at, counted from 1.
    while (
      group + 1 < groups &&
      stsc.readUInt32BE(8 + (group + 1) * 12) <= chunk + 1
    ) {
      group++;
    }
    const inChunk = stsc.readUInt32BE(8 + group * 12 + 4);
    let at = stco.readUInt32BE(8 + chunk * 4);
    for (let i = 0; i < inChunk && frames.length < total; i++) {
      const size = fixedSize || stsz.readUInt32BE(12 + frames.length * 4);
      if (at + size > file.length) {
        return frames;
      }
      frames.push(file.subarray(at, at + size));
      at += size;
    }
  }
  return frames;
}

/** Lets a frame be played on its own, outside the MP4 file it came from. */
function adtsHeader(
  frameBytes: number,
  rateIndex: number,
  channels: number,
): Buffer {
  const length = frameBytes + ADTS_HEADER_BYTES;
  return Buffer.from([
    0xff,
    0xf1,
    ((AAC_LC - 1) << 6) | (rateIndex << 2) | (channels >> 2),
    ((channels & 3) << 6) | (length >> 11),
    (length >> 3) & 0xff,
    ((length & 7) << 5) | 0x1f,
    0xfc,
  ]);
}

export function trimMp4(file: Buffer, seconds: number): Clip | null {
  const table = findBox(file, ['moov', 'trak', 'mdia', 'minf', 'stbl']);
  const [stsd, stsz, stsc, stco] = ['stsd', 'stsz', 'stsc', 'stco'].map(
    (name) => table && findBox(table, [name]),
  );
  if (!stsd || !stsz || !stsc || !stco) {
    return null;
  }
  const config = readAudioConfig(stsd);
  if (config === null || config >>> 11 !== AAC_LC) {
    return null;
  }
  const rateIndex = (config >>> 7) & 15;
  const channels = (config >>> 3) & 15;
  const sampleRate = SAMPLE_RATES[rateIndex];
  const frames = readFrames(file, { stsz, stsc, stco });
  if (!sampleRate || !channels || frames.length === 0) {
    return null;
  }

  const sizes = frames.map((frame) => frame.length).sort((a, b) => a - b);
  const audibleSize =
    sizes[Math.floor(sizes.length / 2)] * AUDIBLE_SHARE_OF_MEDIAN;
  const span = snippetFrames(
    frames.map((frame) => frame.length >= audibleSize),
    sampleRate / SAMPLES_PER_FRAME,
    seconds,
  );
  if (!span) {
    return null;
  }
  return {
    contentType: 'audio/aac',
    audio: Buffer.concat(
      frames
        .slice(span.start, span.end)
        .flatMap((frame) => [
          adtsHeader(frame.length, rateIndex, channels),
          frame,
        ]),
    ),
  };
}
