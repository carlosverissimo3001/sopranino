import { trimMp3 } from './trim-mp3';
import { trimMp4 } from './trim-mp4';

export interface Clip {
  contentType: string;
  audio: Buffer;
}

/**
 * The first `seconds` of a preview, and nothing that says which song it is:
 * only bare audio frames are kept, so tags and the length of the whole file
 * stay behind. No decoder is involved. Null when the file cannot be read.
 */
export function trimClip(file: Buffer, seconds: number): Clip | null {
  try {
    // Deezer and Spotify serve MP3, iTunes AAC in an MP4 file.
    return file.toString('latin1', 4, 8) === 'ftyp'
      ? trimMp4(file, seconds)
      : trimMp3(file, seconds);
  } catch {
    // A length in a broken file can point past its end.
    return null;
  }
}
