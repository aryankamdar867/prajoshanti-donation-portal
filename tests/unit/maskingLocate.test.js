import { describe, expect, it } from 'vitest';
import { allMaskRects, locateAadhaarNumbers, verifyMaskedText } from '../../src/services/masking/locate';
import { breakChecksum, makeAadhaar } from '../helpers/aadhaar';

const NUMBER = makeAadhaar('45678901234');
const OTHER = makeAadhaar('59876543210');

/** Builds an OCR line of 4-digit words with per-character boxes. */
function numberLine(digits, { x = 100, y = 500, charW = 26, gap = 20, h = 40, conf = 95, tiltPerChar = 0, withSymbols = true } = {}) {
  const words = [];
  let cx = x;
  for (let g = 0; g < digits.length / 4; g += 1) {
    const text = digits.slice(g * 4, g * 4 + 4);
    const symbols = text.split('').map((ch, i) => {
      const dy = (g * 4 + i) * tiltPerChar;
      return { text: ch, confidence: conf, bbox: { x0: cx + i * charW, y0: y + dy, x1: cx + (i + 1) * charW - 2, y1: y + h + dy } };
    });
    words.push({
      text,
      confidence: conf,
      bbox: { x0: symbols[0].bbox.x0, y0: Math.min(...symbols.map((s) => s.bbox.y0)), x1: symbols[3].bbox.x1, y1: Math.max(...symbols.map((s) => s.bbox.y1)) },
      symbols: withSymbols ? symbols : [],
    });
    cx += 4 * charW + gap;
  }
  return { text: words.map((w) => w.text).join(' '), confidence: conf, words };
}

const nameLine = { text: 'Meena Kumari', confidence: 95, words: [{ text: 'Meena', confidence: 95, bbox: { x0: 100, y0: 200, x1: 200, y1: 240 }, symbols: [] }] };

const centre = (b) => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });
const inside = (p, rects) => rects.some((r) => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1);
const overlaps = (b, rects) => rects.some((r) => b.x0 < r.x1 && b.x1 > r.x0 && b.y0 < r.y1 && b.y1 > r.y0);
const digitBoxes = (line) => line.words.flatMap((w) => w.symbols.map((s) => s.bbox));

describe('locateAadhaarNumbers', () => {
  it('masks exactly the first eight digits of a 4-4-4 number', () => {
    const line = numberLine(NUMBER);
    const result = locateAadhaarNumbers([nameLine, line]);
    expect(result).toMatchObject({ confident: true, digits: NUMBER, reason: null });
    const rects = allMaskRects(result);
    const boxes = digitBoxes(line);
    boxes.slice(0, 8).forEach((b) => expect(inside(centre(b), rects)).toBe(true));
    boxes.slice(8).forEach((b) => expect(overlaps(b, rects)).toBe(false));
    // the space between the 1st and 2nd group is covered too
    expect(inside({ x: boxes[3].x1 + 10, y: centre(boxes[3]).y }, rects)).toBe(true);
  });

  it('covers padding around the digits', () => {
    const line = numberLine(NUMBER);
    const [first] = allMaskRects(locateAadhaarNumbers([line]));
    expect(first.y0).toBeLessThan(500);
    expect(first.y1).toBeGreaterThan(540);
    expect(first.x0).toBeLessThan(100);
  });

  it('follows tilted text with one rectangle per digit group', () => {
    const line = numberLine(NUMBER, { tiltPerChar: -3 });
    const rects = allMaskRects(locateAadhaarNumbers([line]));
    expect(rects).toHaveLength(2);
    digitBoxes(line).slice(0, 8).forEach((b) => {
      expect(b.y0).toBeGreaterThanOrEqual(Math.min(...rects.map((r) => r.y0)));
      expect(inside(centre(b), rects)).toBe(true);
    });
    digitBoxes(line).slice(8).forEach((b) => expect(overlaps(b, rects)).toBe(false));
  });

  it('handles a single 12-digit word and words without symbol boxes', () => {
    const merged = numberLine(NUMBER, { gap: 0 });
    const single = {
      text: NUMBER,
      confidence: 95,
      words: [{ text: NUMBER, confidence: 95, bbox: { x0: 100, y0: 500, x1: 100 + 12 * 26, y1: 540 }, symbols: merged.words.flatMap((w) => w.symbols) }],
    };
    const r1 = locateAadhaarNumbers([single]);
    expect(r1.confident).toBe(true);
    expect(allMaskRects(r1)[0].x1).toBeLessThan(100 + 8 * 26);

    const noSymbols = numberLine(NUMBER, { withSymbols: false });
    const r2 = locateAadhaarNumbers([noSymbols]);
    expect(r2.confident).toBe(true);
    const lastGroup = noSymbols.words[2].bbox;
    expect(overlaps(lastGroup, allMaskRects(r2))).toBe(false);
  });

  it('repairs letter/digit confusions inside number words', () => {
    const line = numberLine(NUMBER);
    line.words[1].text = line.words[1].text.replace(/0/g, 'O');
    line.words[1].symbols.forEach((s) => (s.text = s.text.replace('0', 'O')));
    expect(locateAadhaarNumbers([line]).digits).toBe(NUMBER);
  });

  it('masks every occurrence of the number', () => {
    const top = numberLine(NUMBER, { y: 300 });
    const bottom = numberLine(NUMBER, { y: 900 });
    const result = locateAadhaarNumbers([top, nameLine, bottom]);
    expect(result.confident).toBe(true);
    expect(result.occurrences).toHaveLength(2);
    const rects = allMaskRects(result);
    [...digitBoxes(top).slice(0, 8), ...digitBoxes(bottom).slice(0, 8)].forEach((b) => expect(inside(centre(b), rects)).toBe(true));
  });

  it('ignores 16-digit Virtual IDs', () => {
    const vid = numberLine('9123456789012345', { y: 600 });
    vid.text = `VID : ${vid.text}`;
    const result = locateAadhaarNumbers([vid]);
    expect(result.occurrences).toHaveLength(0);
    expect(result.reason).toBe('not_found');
    // also when OCR misses the "VID" label
    const unlabelled = numberLine('9123456789012345');
    expect(locateAadhaarNumbers([unlabelled]).occurrences).toHaveLength(0);
  });

  it('refuses to mask from a sideways (top-to-bottom) reading', () => {
    // Tesseract can read a 90°-rotated photo's vertical text; its boxes then run downwards.
    const vertical = {
      text: NUMBER.replace(/(\d{4})(?=\d)/g, '$1 '),
      confidence: 95,
      words: [0, 1, 2].map((g) => {
        const symbols = NUMBER.slice(g * 4, g * 4 + 4).split('').map((ch, i) => ({
          text: ch,
          confidence: 95,
          bbox: { x0: 500, y0: 100 + (g * 4 + i) * 30 + g * 20, x1: 540, y1: 126 + (g * 4 + i) * 30 + g * 20 },
        }));
        return { text: NUMBER.slice(g * 4, g * 4 + 4), confidence: 95, bbox: { x0: 500, y0: symbols[0].bbox.y0, x1: 540, y1: symbols[3].bbox.y1 }, symbols };
      }),
    };
    const result = locateAadhaarNumbers([vertical]);
    expect(result.confident).toBe(false);
    expect(result.reason).toBe('sideways');
    expect(allMaskRects(result)).toEqual([]);
  });

  it('does not join numbers that are far apart', () => {
    const line = numberLine(NUMBER, { gap: 200 });
    expect(locateAadhaarNumbers([line]).occurrences).toHaveLength(0);
  });

  it.each([
    ['not_found', [nameLine]],
    ['checksum_failed', [numberLine(breakChecksum(NUMBER))]],
    ['ambiguous', [numberLine(NUMBER), numberLine(OTHER, { y: 800 })]],
    ['low_confidence', [numberLine(NUMBER, { conf: 40 })]],
  ])('is not confident when %s', (reason, lines) => {
    const result = locateAadhaarNumbers(lines);
    expect(result.confident).toBe(false);
    expect(result.reason).toBe(reason);
  });

  it('still suggests rectangles when the checksum fails (for manual review)', () => {
    const result = locateAadhaarNumbers([numberLine(breakChecksum(NUMBER))]);
    expect(allMaskRects(result).length).toBeGreaterThan(0);
  });
});

describe('verifyMaskedText', () => {
  const g = [NUMBER.slice(0, 4), NUMBER.slice(4, 8), NUMBER.slice(8)];
  const lines = (...texts) => texts.map((text) => ({ text, confidence: 90, words: [] }));

  it('passes when only the last four digits remain', () => {
    expect(verifyMaskedText(lines('Meena Kumari', `■■■■ ■■■■ ${g[2]}`), NUMBER)).toMatchObject({ ok: true, lastFourVisible: true });
  });

  it('fails when the whole number is still readable', () => {
    const result = verifyMaskedText([numberLine(NUMBER)], NUMBER);
    expect(result.ok).toBe(false);
    expect(result.problems.join(' ')).toMatch(/complete Aadhaar number/);
  });

  it('fails when a group of the first eight digits leaks', () => {
    expect(verifyMaskedText(lines(`${g[0]} ${g[1]}`), NUMBER).ok).toBe(false);
    expect(verifyMaskedText(lines(`#### ${g[1]} ${g[2]}`), NUMBER).ok).toBe(false);
  });

  it('fails on any other checksum-valid number even when the masked number is unknown', () => {
    expect(verifyMaskedText([numberLine(OTHER)], null).ok).toBe(false);
    expect(verifyMaskedText(lines('nothing readable'), null)).toMatchObject({ ok: true, lastFourVisible: null });
  });

  it('reports when the last four digits are not readable', () => {
    expect(verifyMaskedText(lines('Meena Kumari'), NUMBER).lastFourVisible).toBe(false);
  });
});
