// @vitest-environment node
//
// End-to-end check of the real Tesseract engine (same English model the app
// self-hosts) + our Aadhaar parser on FICTITIOUS specimen images in
// tests/fixtures. The browser-only canvas pre-processing step is not exercised
// here; the raw image is given to Tesseract directly.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorker, OEM } from 'tesseract.js';
import { parseAadhaarText } from '../../src/services/ocr/aadhaarParser';

const ROOT = join(import.meta.dirname, '..', '..');
const EXPECTED_NUMBER = '4567 8901 2341';

let worker;

async function linesOf(file) {
  const { data } = await worker.recognize(readFileSync(join(ROOT, 'tests/fixtures', file)), {}, { text: true, blocks: true });
  const lines = [];
  for (const block of data.blocks ?? []) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) {
        // Same shape as src/services/ocr/tesseractProvider.js produces.
        lines.push({
          text: line.text,
          confidence: line.confidence,
          words: (line.words ?? []).map((w) => ({ text: w.text, confidence: w.confidence })),
        });
      }
    }
  }
  return lines;
}

beforeAll(async () => {
  worker = await createWorker('eng', OEM.LSTM_ONLY, {
    langPath: join(ROOT, 'node_modules/@tesseract.js-data/eng/4.0.0_best_int'),
    cacheMethod: 'none',
  });
}, 60000);

afterAll(async () => {
  await worker?.terminate();
});

describe('Tesseract + Aadhaar parser on specimen cards', () => {
  it('reads a clean, flat scan', async () => {
    const result = parseAadhaarText(await linesOf('specimen-card-clean.jpg'), { today: '2026-12-08' });
    expect(result.fields.full_name).toBe('Meena Kumari');
    expect(result.fields.date_of_birth).toBe('1968-08-14');
    expect(result.fields.gender).toBe('female');
    expect(result.fields.aadhaar_number).toBe(EXPECTED_NUMBER);
    // Correct values should not be flagged just because Devanagari shares the line.
    expect(result.lowConfidence).toEqual([]);
    expect(result.fieldConfidence).toBeGreaterThanOrEqual(70);
  }, 60000);

  it('reads a tilted, blurred, low-contrast phone-style photo', async () => {
    const result = parseAadhaarText(await linesOf('specimen-card-phone.jpg'), { today: '2026-12-08' });
    // Whatever is extracted must be either correct or absent/flagged — never silently wrong.
    expect(result.fields.aadhaar_number).toBe(EXPECTED_NUMBER);
    expect(result.fields.date_of_birth).toBe('1968-08-14');
    expect(result.fields.gender).toBe('female');
    expect(['Meena Kumari', '']).toContain(result.fields.full_name);
  }, 60000);
});
