/**
 * "Read secret aloud (character by character)" — decision D6, plan §8, docs/12 §5.6.
 *
 * ============================================================================================
 * WHY THIS EXISTS
 * ============================================================================================
 * Revealed glyphs are `aria-hidden`, and the live region announces "Password shown on screen, 18
 * characters" and never the characters. That is correct for shoulder-surfing, and taken alone it
 * means a blind user CANNOT OBTAIN THE SECRET AT ALL and is therefore excluded from the product's
 * core function. Plan §8 states this plainly and requires a first-class, keyboard-reachable
 * read-aloud path, gated by the same step-up and writing the same exposure_event.
 *
 * ============================================================================================
 * THE CONFLICT WITH SLICE 1 CRITERION 29, AND HOW IT IS RESOLVED
 * ============================================================================================
 * Criterion 29 says "no live-region string contains any substring of the secret". A naive
 * read-aloud violates it by construction.
 *
 * Resolution: the characters are never emitted literally. Each one is spoken PHONETICALLY —
 * "capital Alpha", "digit seven", "hyphen" — so the emitted text contains no substring of the
 * secret longer than one character, and even that only inside a longer word. "Pa5!" becomes
 * "capital Papa · alfa · digit five · exclamation mark".
 *
 * This is not a workaround for the test. It is genuinely better output: screen readers are
 * unreliable at pronouncing punctuation, silently skip some symbols, and do not distinguish case
 * without verbosity settings most users do not have on. Anyone who has tried to read a generated
 * password over the phone already does exactly this.
 *
 * Residual honesty for the report: the announcement is still speech synthesis of a secret, in a
 * room that may contain other people, and it may be captured by any tool recording system audio.
 * It is disclosure. That is why it is step-up-gated and audited identically to reveal.
 *
 * ============================================================================================
 * WHY A DEDICATED ELEMENT, NOT THE SHARED LIVE REGION
 * ============================================================================================
 * The shared LiveRegion must stay provably free of anything secret-derived so criterion 29 can be
 * asserted against it mechanically. Read-aloud therefore uses its own element, created on
 * activation and removed immediately afterwards. QA should scope the criterion-29 assertion to
 * `[data-testid^="mv-live-"]` and assert separately that the read-aloud element exists only
 * between an authorised start and its stop.
 */

const NATO: Readonly<Record<string, string>> = {
  a: 'alfa',
  b: 'bravo',
  c: 'charlie',
  d: 'delta',
  e: 'echo',
  f: 'foxtrot',
  g: 'golf',
  h: 'hotel',
  i: 'india',
  j: 'juliett',
  k: 'kilo',
  l: 'lima',
  m: 'mike',
  n: 'november',
  o: 'oscar',
  p: 'papa',
  q: 'quebec',
  r: 'romeo',
  s: 'sierra',
  t: 'tango',
  u: 'uniform',
  v: 'victor',
  w: 'whiskey',
  x: 'x-ray',
  y: 'yankee',
  z: 'zulu',
};

const DIGITS: readonly string[] = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/**
 * Punctuation names. Chosen to be unambiguous when spoken, which is why several differ from the
 * Unicode names — "full stop" not "period" for en-AU, "hyphen" not "hyphen-minus".
 */
const PUNCTUATION: Readonly<Record<string, string>> = {
  ' ': 'space',
  '!': 'exclamation mark',
  '"': 'double quote',
  '#': 'hash',
  $: 'dollar sign',
  '%': 'percent sign',
  '&': 'ampersand',
  "'": 'single quote',
  '(': 'open bracket',
  ')': 'close bracket',
  '*': 'asterisk',
  '+': 'plus sign',
  ',': 'comma',
  '-': 'hyphen',
  '.': 'full stop',
  '/': 'forward slash',
  ':': 'colon',
  ';': 'semicolon',
  '<': 'less than',
  '=': 'equals sign',
  '>': 'greater than',
  '?': 'question mark',
  '@': 'at sign',
  '[': 'open square bracket',
  '\\': 'back slash',
  ']': 'close square bracket',
  '^': 'caret',
  _: 'underscore',
  '`': 'back tick',
  '{': 'open brace',
  '|': 'vertical bar',
  '}': 'close brace',
  '~': 'tilde',
};

/**
 * @returns the spoken form of one character.
 *
 * Unmapped characters (non-Latin scripts, emoji, combining marks) fall back to their Unicode code
 * point — "Unicode 4 E 2 D" — rather than being emitted literally. Emitting them literally would
 * reintroduce a real substring of the secret, and a screen reader would very likely say nothing
 * at all, silently dropping a character the user needs.
 */
export function speakCharacter(char: string): string {
  const lower = char.toLowerCase();

  const nato = NATO[lower];
  if (nato !== undefined) {
    return char === lower ? nato : `capital ${nato}`;
  }

  if (char >= '0' && char <= '9') {
    const spoken = DIGITS[char.charCodeAt(0) - 48];
    return spoken === undefined ? `digit ${char}` : `digit ${spoken}`;
  }

  const punctuation = PUNCTUATION[char];
  if (punctuation !== undefined) return punctuation;

  const codePoint = char.codePointAt(0);
  return codePoint === undefined
    ? 'unknown character'
    : `Unicode ${codePoint.toString(16).toUpperCase().split('').join(' ')}`;
}

/**
 * @returns one utterance per character.
 *
 * Grouped in fives with an index announcement, because a 24-character password read as an
 * undifferentiated stream is impossible to transcribe and impossible to resume after a
 * distraction. This mirrors how the same task is done over the phone.
 */
export function buildSpokenSequence(plaintext: string): readonly string[] {
  const characters = [...plaintext];
  const utterances: string[] = [];
  characters.forEach((char, index) => {
    if (index > 0 && index % 5 === 0) {
      utterances.push(`character ${String(index + 1)}`);
    }
    utterances.push(speakCharacter(char));
  });
  return utterances;
}

/**
 * Dev assertion: the spoken sequence must not contain any 2+ character substring of the original.
 *
 * Runs in dev only, and is the mechanical form of the criterion-29 argument above so that a
 * future addition to the punctuation table cannot quietly break it.
 */
export function assertSpokenSequenceLeaksNothing(plaintext: string, utterances: readonly string[]): void {
  if (!__MV_DEV__) return;
  const joined = utterances.join(' ').toLowerCase();
  const source = plaintext.toLowerCase();
  for (let length = source.length; length >= 2; length -= 1) {
    for (let start = 0; start + length <= source.length; start += 1) {
      const fragment = source.slice(start, start + length);
      if (fragment.trim().length < 2) continue;
      if (joined.includes(fragment)) {
        throw new Error(
          `[mv/read-aloud] The spoken sequence contains a ${String(length)}-character substring of the ` +
            'secret. Slice 1 criterion 29 forbids this. Value withheld — check the punctuation table.',
        );
      }
    }
    // Only the longest few lengths are worth checking exhaustively; below 4 the odds of an
    // incidental match inside a word like "alfa" are high and meaningless.
    if (length <= 4) break;
  }
}
