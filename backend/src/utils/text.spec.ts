import {
  foldForMatch,
  normalizeLoose,
  normalizeTrackNameForMatch,
} from './text';

describe('normalizeLoose', () => {
  it('folds case', () => {
    expect(normalizeLoose('Taylor Swift')).toBe('taylor swift');
  });

  it('folds accents, so Beyonce and Beyoncé key the same', () => {
    expect(normalizeLoose('Beyoncé')).toBe(normalizeLoose('Beyonce'));
  });

  it('drops punctuation', () => {
    expect(normalizeLoose('Tyler, the Creator!')).toBe('tyler the creator');
  });

  it('collapses and trims whitespace', () => {
    expect(normalizeLoose('  Daft   Punk \n')).toBe('daft punk');
  });

  it('keeps digits, which are part of plenty of names', () => {
    expect(normalizeLoose('Blink-182')).toBe('blink 182');
  });

  it('rebuilds spaced-out words, inheriting normalizeText', () => {
    expect(normalizeLoose('D A F T P U N K')).toBe('daftpunk');
  });

  it('is empty when nothing is left to key on', () => {
    expect(normalizeLoose('!!!')).toBe('');
  });
});

describe('normalizeTrackNameForMatch', () => {
  it.each([
    'Halo (Live)',
    'Halo [Remastered]',
    'Halo - 2011 Remaster',
    'Halo [feat. Someone] (Live) [2011 Remaster]',
    'Halo (Remix) [Live] - Bonus Track',
  ])('leaves only the song of "%s"', (title) => {
    expect(normalizeTrackNameForMatch(title)).toBe('Halo');
  });

  it.each(['(Intro)', '[Untitled]', '???'])(
    'keeps "%s", which would leave nothing behind',
    (title) => {
      expect(normalizeTrackNameForMatch(title)).toBe(title);
    },
  );
});

describe('foldForMatch', () => {
  it.each([
    ['Don’t Stop', "Don't Stop"],
    ["Creepin'", 'Creepin'],
    ['Beyoncé', 'Beyonce'],
    ['Beyonce\u0301', 'Beyoncé'],
    ['Simon & Garfunkel', 'Simon and Garfunkel'],
    ['You & I', 'You and I'],
    ['J. Balvin', 'J Balvin'],
  ])('writes "%s" and "%s" the same way', (a, b) => {
    expect(foldForMatch(a)).toBe(foldForMatch(b));
  });

  it.each([
    ['雪の華', '桜'],
    ['はな', 'ばな'],
    ['की', 'का'],
    ['+', '÷'],
    ['+ (Deluxe)', '÷ (Deluxe)'],
    ['!!!', '???'],
    ['1+1', '11'],
  ])('keeps "%s" and "%s" apart', (a, b) => {
    expect(foldForMatch(a)).not.toBe(foldForMatch(b));
    expect(foldForMatch(a)).not.toBe('');
  });
});
