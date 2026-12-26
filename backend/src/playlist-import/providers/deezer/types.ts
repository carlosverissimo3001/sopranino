export interface DeezerPlaylistTrack {
  id?: number;
  title?: string;
  isrc?: string;
  rank?: number;
  readable?: boolean;
  preview?: string;
  /** Only on a song read by itself, never on one in a playlist's list. */
  release_date?: string;
  artist?: { name?: string };
  album?: {
    id?: number;
    title?: string;
    cover_xl?: string;
    cover_big?: string;
  };
}

export interface DeezerPlaylist {
  id: number;
  title: string;
  checksum?: string;
  nb_tracks?: number;
  public?: boolean;
  picture_xl?: string;
  picture_big?: string;
}
