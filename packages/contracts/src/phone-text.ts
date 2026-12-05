// Phone numbers in free text (T1705 review). A worker's "Sobre mí" is shown to restaurants, so it must not carry a
// phone number: another user's phone only leaves through revealPhone. This is a heuristic on digit runs, not a parser.
//
// A "phone-like" run is a run of digits, optionally separated by spaces, dots, dashes and parentheses, with at least
// 7 digits in all. Two shapes are NOT phones, so ordinary text passes:
//   - a run of 8 digits or fewer whose groups are all 2 or 4 digits long: years and ranges ("2019-2023"), dates
//     ("2026-12-05", "05.12.26"). A 7-digit number such as 555-0100 has a 3-digit group, so it is still caught.
//   - anything under 7 digits ("5 años", "12.50", "24/7").
// A "+1" prefix followed by three digits is always a phone ("+1 787...").

/** Free-text message for the refusal; the web form and the Marketplace field error both show this text. */
export const BIO_PHONE_MESSAGE = 'No incluyas números de teléfono en «Sobre mí». Los restaurantes te contactan por la app.';

const CANDIDATE = /\(?\+?\d(?:[\s.\-()]*\d)*/g;
const PLUS_ONE_PREFIX = /\+\s*1[\s.\-()]*\d{3}/;

/** True when one digit run (as matched by CANDIDATE) looks like a phone number. */
export function isPhoneLikeRun(run: string): boolean {
  const digits = run.replace(/\D/g, '');
  if (digits.length < 7) return false;
  const groups = run.split(/\D+/).filter(Boolean);
  if (digits.length <= 8 && groups.every((g) => g.length === 2 || g.length === 4)) return false;
  return true;
}

/** True when the text carries a phone-like number (see the rules above). */
export function containsPhoneNumber(text: string): boolean {
  if (PLUS_ONE_PREFIX.test(text)) return true;
  for (const m of text.matchAll(CANDIDATE)) if (isPhoneLikeRun(m[0])) return true;
  return false;
}

/**
 * The text with every phone-like run replaced by "•••". Used on output, so a bio written before the rule existed
 * never shows a number. Text without a phone comes back unchanged.
 */
export function maskPhoneNumbers(text: string): string {
  const masked = text.replace(CANDIDATE, (run) => (isPhoneLikeRun(run) ? '•••' : run));
  return PLUS_ONE_PREFIX.test(masked) ? masked.replace(PLUS_ONE_PREFIX, '•••') : masked;
}
