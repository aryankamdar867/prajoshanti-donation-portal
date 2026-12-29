// Pure (DOM-free) logic for finding Aadhaar numbers in OCR output, computing
// the rectangles that hide the first eight digits, and checking a masked
// image's OCR output. Coordinates are image pixels: { x0, y0, x1, y1 }.
import { verhoeffValid } from '../../utils/aadhaar';

export const MIN_WORD_CONFIDENCE = 60;

const CONFUSIONS = { O: '0', o: '0', D: '0', Q: '0', I: '1', l: '1', '|': '1', '!': '1', S: '5', s: '5', B: '8', Z: '2' };

function toDigit(char, wordHasDigits) {
  if (/\d/.test(char)) return char;
  if (wordHasDigits && CONFUSIONS[char]) return CONFUSIONS[char];
  return null;
}

const width = (r) => r.x1 - r.x0;
const height = (r) => r.y1 - r.y0;
const union = (rects) => ({
  x0: Math.min(...rects.map((r) => r.x0)),
  y0: Math.min(...rects.map((r) => r.y0)),
  x1: Math.max(...rects.map((r) => r.x1)),
  y1: Math.max(...rects.map((r) => r.y1)),
});

/**
 * Per-character boxes for a word. Uses Tesseract's symbol boxes when they
 * line up with the text, otherwise splits the word box proportionally.
 */
function characterBoxes(word) {
  const text = String(word.text ?? '');
  const symbols = word.symbols ?? [];
  if (symbols.length === text.length && symbols.every((s) => s.bbox)) {
    return symbols.map((s) => ({ char: s.text, bbox: s.bbox }));
  }
  if (!word.bbox || !text.length) return [];
  const step = width(word.bbox) / text.length;
  return text.split('').map((char, i) => ({
    char,
    bbox: { x0: word.bbox.x0 + step * i, y0: word.bbox.y0, x1: word.bbox.x0 + step * (i + 1), y1: word.bbox.y1 },
  }));
}

/**
 * Splits a line into runs of digits. A run continues across words separated by
 * a normal space (the 4-4-4 grouping) and breaks on any non-digit character
 * or an unusually wide gap.
 */
function digitRuns(line) {
  const runs = [];
  let run = [];
  let lastBox = null;
  const close = () => {
    if (run.length) runs.push(run);
    run = [];
    lastBox = null;
  };
  (line.words ?? []).forEach((word, wordIndex) => {
    const text = String(word.text ?? '');
    const hasDigits = (text.match(/\d/g) || []).length >= 2;
    const chars = characterBoxes(word);
    if (!chars.length) {
      close();
      return;
    }
    // A gap wider than ~2 character heights means a different number.
    if (lastBox && chars[0].bbox.x0 - lastBox.x1 > 2.2 * Math.max(height(lastBox), 1)) close();
    for (const { char, bbox } of chars) {
      const digit = toDigit(char, hasDigits);
      if (digit === null) {
        close();
        continue;
      }
      run.push({ digit, bbox, wordIndex, confidence: Number(word.confidence) || 0 });
      lastBox = bbox;
    }
  });
  close();
  return runs;
}

/**
 * True when the digits run left-to-right. Tesseract can read a sideways photo's
 * vertical text correctly, but then the boxes run top-to-bottom and the masking
 * geometry (which assumes horizontal text) would be wrong — so such a reading
 * is not used; the pipeline tries the next rotation instead.
 */
function isHorizontal(run) {
  const c = run.map((d) => ({ x: (d.bbox.x0 + d.bbox.x1) / 2, y: (d.bbox.y0 + d.bbox.y1) / 2 }));
  const dx = c[c.length - 1].x - c[0].x;
  const dy = c[c.length - 1].y - c[0].y;
  if (dx <= 0 || Math.abs(dy) > dx * 0.5) return false; // steeper than ~27°
  return c.every((p, i) => i === 0 || p.x > c[i - 1].x - 1);
}

/**
 * Rectangles covering run[0..7] (one per word, so tilted text is followed),
 * padded but never reaching the 9th digit.
 */
function maskRectsFor(run) {
  const firstEight = run.slice(0, 8);
  const ninth = run[8].bbox;
  const byWord = new Map();
  for (const d of firstEight) {
    if (!byWord.has(d.wordIndex)) byWord.set(d.wordIndex, []);
    byWord.get(d.wordIndex).push(d.bbox);
  }
  const charHeight = Math.max(...firstEight.map((d) => height(d.bbox)), 1);
  const padY = charHeight * 0.3;
  const padX = charHeight * 0.25;
  // Never reach the 9th digit: stop a little before it.
  const limit = ninth.x0 - Math.max(2, (ninth.x0 - firstEight[7].bbox.x1) * 0.4);

  const rects = [...byWord.values()]
    .map(union)
    .sort((a, b) => a.x0 - b.x0)
    .map((u) => ({ x0: u.x0 - padX, y0: u.y0 - padY, x1: u.x1 + padX, y1: u.y1 + padY }));
  // Bridge the space between digit groups so no sliver of a digit stays visible.
  for (let i = 0; i < rects.length - 1; i += 1) rects[i].x1 = Math.max(rects[i].x1, rects[i + 1].x0);
  return rects
    .map((r) => ({ x0: Math.round(r.x0), y0: Math.round(r.y0), x1: Math.round(Math.min(r.x1, limit)), y1: Math.round(r.y1) }))
    .filter((r) => width(r) > 0 && height(r) > 0);
}

/**
 * Finds every 12-digit number (4-4-4 or contiguous) in OCR lines.
 * 16-digit Virtual IDs are skipped.
 *
 * @returns {{
 *   occurrences: {digits: string, valid: boolean, confidence: number, rects: object[], keep: object}[],
 *   digits: string|null,          // the Aadhaar number, when unambiguous
 *   confident: boolean,           // safe to mask automatically
 *   reason: string|null,          // why not confident
 * }}
 */
export function locateAadhaarNumbers(lines) {
  const occurrences = [];
  for (const line of lines ?? []) {
    if (/\bVID\b/i.test(line.text ?? '')) continue;
    for (const run of digitRuns(line)) {
      if (run.length !== 12) continue;
      const digits = run.map((d) => d.digit).join('');
      const horizontal = isHorizontal(run);
      occurrences.push({
        digits,
        valid: /^[2-9]/.test(digits) && verhoeffValid(digits),
        horizontal,
        confidence: Math.round(Math.min(...run.map((d) => d.confidence))),
        rects: horizontal ? maskRectsFor(run) : [],
        keep: union(run.slice(8).map((d) => d.bbox)),
      });
    }
  }

  const valid = occurrences.filter((o) => o.valid);
  const distinct = [...new Set(valid.map((o) => o.digits))];
  let reason = null;
  if (!occurrences.length) reason = 'not_found';
  else if (!valid.length) reason = 'checksum_failed';
  else if (valid.some((o) => !o.horizontal)) reason = 'sideways';
  else if (distinct.length > 1) reason = 'ambiguous';
  else if (valid.some((o) => o.confidence < MIN_WORD_CONFIDENCE)) reason = 'low_confidence';

  return {
    occurrences,
    digits: distinct.length === 1 ? distinct[0] : null,
    confident: reason === null,
    reason,
  };
}

/** All mask rectangles (every 12-digit occurrence, valid or not). */
export function allMaskRects(located) {
  return located.occurrences.flatMap((o) => o.rects);
}

/**
 * Checks OCR output of a MASKED image. Fails if the first eight digits (or
 * any checksum-valid Aadhaar number) can still be read.
 * @param {object[]} lines  OCR lines of the masked image
 * @param {string|null} digits  the number that was masked, if known
 */
export function verifyMaskedText(lines, digits) {
  const problems = [];
  const located = locateAadhaarNumbers(lines);
  if (located.occurrences.some((o) => o.valid)) problems.push('A complete Aadhaar number is still readable.');

  const compact = (lines ?? []).map((l) => String(l.text ?? '').replace(/[\s-]/g, '')).join('\n');
  if (digits) {
    const [g1, g2, g3] = [digits.slice(0, 4), digits.slice(4, 8), digits.slice(8)];
    if (compact.includes(g1 + g2) || compact.includes(g2 + g3)) {
      problems.push('Some of the first eight digits are still readable.');
    }
  }
  const lastFourVisible = digits ? compact.includes(digits.slice(8)) : null;
  return { ok: problems.length === 0, problems: [...new Set(problems)], lastFourVisible };
}

export const REASON_MESSAGES = {
  not_found: 'The Aadhaar number could not be found on the photo.',
  checksum_failed: 'The number on the photo could not be read reliably (it fails the Aadhaar checksum).',
  sideways: 'The number could only be read sideways, so its position could not be determined reliably.',
  ambiguous: 'More than one different Aadhaar-like number was found.',
  low_confidence: 'The number was found, but the text recognition confidence is too low to mask it automatically.',
  verification_failed: 'After masking, part of the Aadhaar number could still be read.',
  qr_unmasked: 'A QR code on the card is still readable after masking.',
  error: 'Automatic masking failed on this device.',
};
