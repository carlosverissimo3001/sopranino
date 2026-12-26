import { isDescriptiveTag } from './lastfm-tags';

describe('isDescriptiveTag', () => {
  it.each([
    'Hip-Hop',
    'hip hop',
    'rnb',
    'R&B',
    'alternative rock',
    'K-Pop',
    'Neo-Psychedelia',
    'drum and bass',
    'singer-songwriter',
    'post-punk revival',
    'chipmunk soul',
    'puerto rican pop',
    'trap latino',
    '2-step',
    'rage',
    'Música brasileira',
  ])('keeps the genre %p', (tag) => {
    expect(isDescriptiveTag(tag)).toBe(true);
  });

  it('drops an id somebody used as a tag', () => {
    // Seen in the wild on a real track.
    expect(isDescriptiveTag('-1001760493747')).toBe(false);
  });

  it.each(['1984', '2024', '90s', '70s', '2010s', '2010s rock', 'oldies'])(
    'drops %p, which would give away the era hint',
    (tag) => {
      expect(isDescriptiveTag(tag)).toBe(false);
    },
  );

  // All real, and all shown to players.
  it.each([
    'Playboi Carti',
    'Bruno Mars',
    'Beyoncé',
    'Crowded House',
    'best of 2016',
    'love at first listen',
    'KICK',
    'peter',
    'hype',
    'my top songs',
    'Big Music',
    'rock and roll over',
  ])('drops %p, which is not a genre', (tag) => {
    expect(isDescriptiveTag(tag)).toBe(false);
  });

  it.each(['british', 'dark', 'piano', 'west coast'])(
    'drops %p on its own, though it can describe a genre',
    (tag) => {
      expect(isDescriptiveTag(tag)).toBe(false);
      expect(isDescriptiveTag(`${tag} rap`)).toBe(true);
    },
  );

  it.each(['', '   ', '***'])('drops %p', (tag) => {
    expect(isDescriptiveTag(tag)).toBe(false);
  });
});
