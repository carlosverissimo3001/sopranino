import { trimClip } from './trim-clip';

const MP3_FRAME_BYTES = 417;
const LOUD = 170;
const QUIET = 131;

/** A 128 kbps stereo frame, whose last byte says which one it is. */
function mp3Frame(gain: number, index: number, borrowed = 0): Buffer {
  const frame = Buffer.alloc(MP3_FRAME_BYTES);
  frame.writeUInt32BE(0xfffb9000);
  const write = (at: number, count: number, value: number) => {
    for (let i = 0; i < count; i++) {
      const bit = (value >> (count - 1 - i)) & 1;
      frame[4 + ((at + i) >> 3)] |= bit << (7 - ((at + i) & 7));
    }
  };
  write(0, 9, borrowed);
  for (let granule = 0; granule < 4; granule++) {
    write(20 + granule * 59, 12, 700);
    write(20 + granule * 59 + 21, 8, gain);
  }
  frame.writeUInt16BE(index, MP3_FRAME_BYTES - 2);
  return frame;
}

const mp3Frames = (count: number, gain = LOUD) =>
  Array.from({ length: count }, (_, i) => mp3Frame(gain, i));

/** The frames a clip holds, by the number each was made with. */
const framesIn = (clip: Buffer) =>
  Array.from({ length: clip.length / MP3_FRAME_BYTES }, (_, i) =>
    clip.readUInt16BE((i + 1) * MP3_FRAME_BYTES - 2),
  );

function box(name: string, ...contents: Buffer[]): Buffer {
  const body = Buffer.concat(contents);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8);
  head.write(name, 4, 'latin1');
  return Buffer.concat([head, body]);
}

const words = (...values: number[]) => {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((value, i) => out.writeUInt32BE(value, i * 4));
  return out;
};

/** AAC in an MP4 file, two frames to a chunk, as iTunes serves it. */
function mp4(frames: Buffer[]): Buffer {
  const esds = Buffer.from(
    '000000000380808022000100048080801440150000000000043c5f00043c5f0580808002121006808080' +
      '0102',
    'hex',
  );
  const chunks = Math.ceil(frames.length / 2);
  const build = (audioAt: number) => {
    const offsets: number[] = [];
    let at = audioAt;
    frames.forEach((frame, i) => {
      if (i % 2 === 0) {
        offsets.push(at);
      }
      at += frame.length;
    });
    const table = box(
      'stbl',
      box(
        'stsd',
        words(0, 1),
        box('mp4a', Buffer.alloc(28), box('esds', esds)),
      ),
      box('stsz', words(0, 0, frames.length, ...frames.map((f) => f.length))),
      box('stsc', words(0, 1, 1, 2, 1)),
      box('stco', words(0, chunks, ...offsets)),
    );
    return Buffer.concat([
      box('ftyp', Buffer.from('M4A ')),
      box('moov', box('trak', box('mdia', box('minf', table)))),
      box('udta', Buffer.from('Song title')),
    ]);
  };
  const head = build(0);
  return Buffer.concat([build(head.length + 8), box('mdat', ...frames)]);
}

describe('trimClip', () => {
  it('keeps only as many frames as the snippet lasts', () => {
    const clip = trimClip(Buffer.concat(mp3Frames(1100)), 2);

    expect(clip?.contentType).toBe('audio/mpeg');
    // 2 seconds is 76.6 frames, and two more cover a decoder's start.
    expect(framesIn(clip!.audio)).toEqual([...Array(79).keys()]);
  });

  it('leaves behind the tags and the frame that gives the whole length', () => {
    const tag = Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x0aSong title');
    const info = mp3Frame(0, 999);
    info.write('Info', 36, 'latin1');

    const clip = trimClip(Buffer.concat([tag, info, ...mp3Frames(200)]), 1);

    expect(clip?.audio.includes('Song title')).toBe(false);
    expect(framesIn(clip!.audio)[0]).toBe(0);
  });

  it('starts where the song is first heard', () => {
    const frames = Array.from({ length: 300 }, (_, i) =>
      mp3Frame(i < 40 ? QUIET : LOUD, i),
    );

    expect(framesIn(trimClip(Buffer.concat(frames), 1)!.audio)[0]).toBe(40);
  });

  it('brings along the frames the first one keeps its audio in', () => {
    const frames = Array.from({ length: 300 }, (_, i) =>
      mp3Frame(i < 40 ? QUIET : LOUD, i, 400),
    );

    expect(framesIn(trimClip(Buffer.concat(frames), 1)!.audio)[0]).toBe(38);
  });

  it('plays a song that stays quiet from the beginning', () => {
    const clip = trimClip(Buffer.concat(mp3Frames(300, QUIET)), 1);

    expect(framesIn(clip!.audio)[0]).toBe(0);
  });

  it('cuts an iTunes clip into frames that play without their file', () => {
    const frames = Array.from({ length: 200 }, (_, i) =>
      Buffer.alloc(i < 30 ? 12 : 800, i),
    );

    const clip = trimClip(mp4(frames), 1);

    expect(clip?.contentType).toBe('audio/aac');
    expect(clip?.audio.includes('Song title')).toBe(false);
    // 1 second is 43.1 frames, plus two, each under a 7 byte header.
    expect(clip?.audio).toHaveLength(46 * 807);
    expect(clip?.audio.subarray(0, 8).toString('hex')).toBe('fff1508064fffc1e');
  });

  it('gives nothing for a file that is not audio, or is cut off', () => {
    expect(trimClip(Buffer.from('<html>Not found</html>'), 1)).toBeNull();
    expect(trimClip(Buffer.alloc(0), 1)).toBeNull();
    expect(trimClip(Buffer.concat(mp3Frames(10)), 1)).toBeNull();
    const whole = mp4(mp3Frames(200));
    for (let length = 0; length < 2000; length += 7) {
      expect(trimClip(whole.subarray(0, length), 1)).toBeNull();
    }
  });
});
