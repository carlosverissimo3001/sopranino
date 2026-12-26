import { snippetFrames } from './snippet-frames';
import type { Clip } from './trim-clip';

const SAMPLES_PER_FRAME = 1152;
const HEADER_BYTES = 4;
/** MPEG 1 layer III, the only kind a preview comes in. */
const BITRATES = [
  0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320,
];
const SAMPLE_RATES = [44100, 48000, 32000];

/**
 * A granule's gain, which is as near to loudness as a frame gets without being
 * decoded. Near silence sits around 130 and music well above; on 377 real
 * previews this never skipped into a song.
 */
const AUDIBLE_GAIN = 142;

interface Mp3Frame {
  offset: number;
  length: number;
  sampleRate: number;
  /** Bytes of audio this frame holds, its own or a later frame's. */
  room: number;
  /** Bytes of its audio that sit in the frames before it. */
  borrowed: number;
  gain: number;
}

function readFrame(file: Buffer, offset: number): Mp3Frame | null {
  const header = file.readUInt32BE(offset);
  const isMpeg1Layer3 = header >>> 17 === 0b111111111111101;
  const bitrate = BITRATES[(header >>> 12) & 15];
  const sampleRate = SAMPLE_RATES[(header >>> 10) & 3];
  if (!isMpeg1Layer3 || !bitrate || !sampleRate) {
    return null;
  }
  const length =
    Math.floor((144000 * bitrate) / sampleRate) + ((header >>> 9) & 1);
  if (offset + length > file.length) {
    return null;
  }

  const channels = ((header >>> 6) & 3) === 3 ? 1 : 2;
  const checksumBytes = (header >>> 16) & 1 ? 0 : 2;
  const side = offset + HEADER_BYTES + checksumBytes;
  const sideBytes = channels === 1 ? 17 : 32;
  const bits = (at: number, count: number) => {
    let value = 0;
    for (let i = at; i < at + count; i++) {
      value = value * 2 + ((file[side + (i >> 3)] >> (7 - (i & 7))) & 1);
    }
    return value;
  };

  let gain = 0;
  const firstGranule = 9 + (channels === 1 ? 5 : 3) + 4 * channels;
  for (let i = 0; i < 2 * channels; i++) {
    const granule = firstGranule + i * 59;
    if (bits(granule, 12) > 0) {
      gain = Math.max(gain, bits(granule + 21, 8));
    }
  }

  return {
    offset,
    length,
    sampleRate,
    room: length - HEADER_BYTES - checksumBytes - sideBytes,
    borrowed: bits(0, 9),
    gain,
  };
}

/** An encoder's first frame can hold no sound, only the whole file's length. */
function isInfoFrame(file: Buffer, { offset, length }: Mp3Frame): boolean {
  const body = file.toString('latin1', offset, offset + Math.min(length, 64));
  return /Xing|Info|VBRI/.test(body);
}

function readFrames(file: Buffer): Mp3Frame[] {
  const frames: Mp3Frame[] = [];
  let offset = 0;
  if (file.toString('latin1', 0, 3) === 'ID3') {
    // The tag's length, seven bits to a byte.
    const size = [6, 7, 8, 9].reduce((sum, i) => sum * 128 + file[i], 0);
    offset = 10 + size;
  }
  while (offset + HEADER_BYTES <= file.length) {
    const frame = readFrame(file, offset);
    if (!frame) {
      offset++;
      continue;
    }
    if (frames.length > 0 || !isInfoFrame(file, frame)) {
      frames.push(frame);
    }
    offset += frame.length;
  }
  return frames;
}

export function trimMp3(file: Buffer, seconds: number): Clip | null {
  const frames = readFrames(file);
  if (frames.length === 0) {
    return null;
  }

  const span = snippetFrames(
    frames.map((frame) => frame.gain >= AUDIBLE_GAIN),
    frames[0].sampleRate / SAMPLES_PER_FRAME,
    seconds,
  );
  if (!span) {
    return null;
  }
  // A frame can keep part of its audio in the ones before it, and would be
  // silent without them.
  let first = span.start;
  let missing = frames[first].borrowed;
  while (missing > 0 && first > 0) {
    first--;
    missing -= frames[first].room;
  }

  return {
    contentType: 'audio/mpeg',
    audio: Buffer.concat(
      frames
        .slice(first, span.end)
        .map(({ offset, length }) => file.subarray(offset, offset + length)),
    ),
  };
}
