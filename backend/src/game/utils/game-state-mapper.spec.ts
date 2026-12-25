import { GameStatus } from '@prisma/client';
import { TrackEntity } from '../../track/entities/track.entity';
import { GameSessionEntity } from '../entities/game-session.entity';
import { mapToGameStateDto } from './game-state-mapper';

const track = {
  id: 't1',
  name: 'The Song',
  artistName: 'The Artist',
  previewUrl: 'https://cdn.example/clip.mp3',
  albumImageUrl: 'https://cdn.example/cover.jpg',
  albumName: 'The Album',
} as TrackEntity;

const game = (status: GameStatus) =>
  ({
    id: 'g1',
    currentRound: 0,
    guesses: [],
    status,
  }) as unknown as GameSessionEntity;

describe('mapToGameStateDto', () => {
  it('sends nothing that names the song or its album while playing', () => {
    const state = mapToGameStateDto(
      game(GameStatus.PLAYING),
      track,
      undefined,
      'data:blurred',
    );

    expect(state.albumImageUrl).toBe('data:blurred');
    expect(JSON.stringify(state)).not.toMatch(
      /cover\.jpg|The (Song|Artist|Album)/,
    );
  });

  it.each([GameStatus.WON, GameStatus.LOST])(
    'sends the cover itself once the round is %s',
    (status) => {
      expect(mapToGameStateDto(game(status), track).albumImageUrl).toBe(
        track.albumImageUrl,
      );
    },
  );
});
