// A guess is text from outside, so this must not be slow on a hostile one: it
// takes a few brackets, not any number, and never reads past the next opener.
const TRAILING_BRACKETS = /(?:\s*(?:\([^()]*\)|\[[^[\]]*\])){1,4}\s*$/;

/** A title that is nothing but a suffix, "(Intro)" or "???", is the title. */
function stripUnlessAll(value: string, suffix: RegExp): string {
  return value.replace(suffix, '').trim() || value;
}

/**
 * Strip common version suffixes from a track name so "With Or Without You - Live From Paris"
 * or "Song (Remix)" matches the base "With Or Without You" / "Song".
 */
export function normalizeTrackNameForMatch(value: string): string {
  if (!value || typeof value !== 'string') {
    return '';
  }
  let s = value.trim();
  // Strip trailing brackets, e.g. "(Remix)", "[Live]", "(Radio Edit) [Remastered]"
  s = stripUnlessAll(s, TRAILING_BRACKETS);
  // Strip trailing " - ..." e.g. " - Live From Paris", " - Single Version", " - Remix"
  s = stripUnlessAll(s, /\s+-\s+.*$/);
  // One more pass for "Title (Year Remaster) - Live"
  s = stripUnlessAll(s, TRAILING_BRACKETS);
  // Trailing punctuation, which stripping a suffix can leave on one side only:
  // "I Knew You Were Trouble." against "I Knew You Were Trouble (Taylor's
  // Version)" differs by a single full stop once the parenthetical is gone.
  s = stripUnlessAll(s, /[.,!?;:]+$/);
  return normalizeText(s);
}

/**
 * Normalize text for search/matching: NFC, collapse Unicode spaces, and rebuild
 * "spaced-out" words (e.g. "M a k e   I t" from weird fonts) into "Make It".
 */
export function normalizeText(value: string): string {
  if (!value || typeof value !== 'string') {
    return '';
  }
  // 1. Unicode NFC and replace any space-like/control chars with normal space
  const withNormalSpaces = value
    .normalize('NFC')
    .replace(/[\s\u00A0\u2000-\u200B\u202F\u205F\u3000\uFEFF]+/g, ' ')
    .trim();
  if (!withNormalSpaces) {
    return '';
  }
  // 2. Split on spaces
  const tokens = withNormalSpaces.split(/\s+/);
  // 3. Rebuild words: consecutive single-char tokens → one word; multi-char stays as word
  const words: string[] = [];
  let current: string[] = [];
  for (const t of tokens) {
    if (t.length === 1) {
      current.push(t);
    } else {
      if (current.length) {
        words.push(current.join(''));
        current = [];
      }
      words.push(t);
    }
  }
  if (current.length) {
    words.push(current.join(''));
  }
  return words.join(' ');
}

export function compareText(a: string, b: string): boolean {
  return normalizeText(a.toLowerCase()) === normalizeText(b.toLowerCase());
}

export function normalizeLoose(value: string): string {
  return normalizeText(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * One spelling for names that two catalogues write differently: "Don’t" and
 * "Don't", "Beyoncé" and "Beyonce", "Simon & Garfunkel" and "Simon and
 * Garfunkel". Unlike `normalizeLoose`, it never folds two different names
 * together to get there. Accents only go from Latin and Greek letters, because
 * in other scripts the same marks tell one letter from another (は and ば), and
 * symbols stay, because some names are only told apart by theirs ("+", "÷").
 */
export function foldForMatch(value: string): string {
  const plain = normalizeText(value).toLowerCase();
  const folded = plain
    .normalize('NFD')
    .replace(/([\p{Script=Latin}\p{Script=Greek}])\p{M}+/gu, '$1')
    .normalize('NFC')
    .replace(/['’‘ʼ`´′]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{M}\p{N}\p{S}]+/gu, ' ')
    .trim();
  // "!!!" and "???" have nothing left, and would otherwise equal each other.
  return folded || plain;
}
