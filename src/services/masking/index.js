// Aadhaar image masking — runs entirely in the browser.
//
// secureAadhaarImage(blob):
//   1. Reads the card with local OCR at 0°, 90°, 270° and 180° until a
//      checksum-valid Aadhaar number is found (this also fixes orientation).
//   2. Blacks out the first eight digits of every occurrence and any QR code
//      (older Aadhaar QR codes contain the full number).
//   3. Re-reads the masked image: if any part of the first eight digits or a
//      QR code is still readable, automatic masking is rejected.
//   4. Returns ONLY the masked JPEG (registered as masked) plus the parsed
//      OCR fields. If anything is uncertain it returns `needs_manual` with the
//      upright, unmasked image for the on-screen manual masking editor.
// Unmasked pixels never leave this module except into that editor, and every
// canvas is released as soon as it is no longer needed.
import jsQR from 'jsqr';
import { createRecognizer } from '../ocr/tesseractProvider';
import { parseAadhaarText } from '../ocr/aadhaarParser';
import { allMaskRects, locateAadhaarNumbers, REASON_MESSAGES, verifyMaskedText } from './locate';
import { markMasked } from './registry';
import { canvasToBlobJpeg, decode, drawRotated, releaseCanvas, toOcrCanvas } from '../../utils/image';

export { isMaskedImage } from './registry';
export { REASON_MESSAGES } from './locate';

// [rotation (clockwise), Tesseract layout mode]. 'block' handles cards on busy
// backgrounds; 'auto' handles multi-column pages such as the e-Aadhaar letter.
const ATTEMPTS = [
  [0, 'block'], [0, 'auto'],
  [90, 'block'], [270, 'block'], [180, 'block'],
  [90, 'auto'], [270, 'auto'], [180, 'auto'],
];
const MASK_COLOUR = '#000000';

function scaleBox(box, factor) {
  return box && { x0: box.x0 * factor, y0: box.y0 * factor, x1: box.x1 * factor, y1: box.y1 * factor };
}

function scaleLines(lines, factor) {
  return lines.map((line) => ({
    ...line,
    bbox: scaleBox(line.bbox, factor),
    words: (line.words ?? []).map((word) => ({
      ...word,
      bbox: scaleBox(word.bbox, factor),
      symbols: (word.symbols ?? []).map((s) => ({ ...s, bbox: scaleBox(s.bbox, factor) })),
    })),
  }));
}

function cloneCanvas(source) {
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  canvas.getContext('2d').drawImage(source, 0, 0);
  return canvas;
}

function clampRect(r, canvas) {
  const x0 = Math.max(0, Math.floor(r.x0));
  const y0 = Math.max(0, Math.floor(r.y0));
  const x1 = Math.min(canvas.width, Math.ceil(r.x1));
  const y1 = Math.min(canvas.height, Math.ceil(r.y1));
  return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : null;
}

export function fillRects(canvas, rects) {
  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = MASK_COLOUR;
  for (const rect of rects) {
    const r = clampRect(rect, canvas);
    if (r) ctx.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
  }
  ctx.restore();
}

/**
 * Self-check: every masked rectangle must really be solid black on the
 * canvas before it is encoded. Guards against drawing bugs; never trusts
 * OCR alone to prove that pixels were hidden.
 */
function assertMasked(canvas, rects) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  for (const rect of rects) {
    const r = clampRect(rect, canvas);
    if (!r) continue;
    const { data } = ctx.getImageData(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] > 8 || data[i + 1] > 8 || data[i + 2] > 8) {
        throw new Error('Mask self-check failed: a masked area is not fully covered.');
      }
    }
  }
}

/** Finds QR codes; with `hide`, blacks each out so the next one can be found. */
function findQrRects(canvas, { hide = false, max = 3 } = {}) {
  const work = hide ? canvas : cloneCanvas(canvas);
  const ctx = work.getContext('2d', { willReadFrequently: true });
  const rects = [];
  try {
    for (let i = 0; i < max; i += 1) {
      const { data, width, height } = ctx.getImageData(0, 0, work.width, work.height);
      const code = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' });
      if (!code) break;
      const { topLeftCorner: a, topRightCorner: b, bottomLeftCorner: c, bottomRightCorner: d } = code.location;
      const xs = [a.x, b.x, c.x, d.x];
      const ys = [a.y, b.y, c.y, d.y];
      const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      const pad = size * 0.12; // quiet zone and finder-pattern edges
      const rect = { x0: Math.min(...xs) - pad, y0: Math.min(...ys) - pad, x1: Math.max(...xs) + pad, y1: Math.max(...ys) + pad };
      rects.push(rect);
      fillRects(work, [rect]);
    }
  } finally {
    if (!hide) releaseCanvas(work);
  }
  return rects;
}

async function readCanvas(recognizer, canvas) {
  const { canvas: ocr, scale } = toOcrCanvas(canvas);
  try {
    const { lines } = await recognizer.recognize(ocr);
    return scaleLines(lines, 1 / scale);
  } finally {
    releaseCanvas(ocr);
  }
}

async function verifyCanvas(recognizer, canvas, digits) {
  const text = verifyMaskedText(await readCanvas(recognizer, canvas), digits);
  if (!text.ok) return { ok: false, reason: 'verification_failed', problems: text.problems, lastFourVisible: text.lastFourVisible };
  if (findQrRects(canvas, { max: 1 }).length) {
    return { ok: false, reason: 'qr_unmasked', problems: [REASON_MESSAGES.qr_unmasked], lastFourVisible: text.lastFourVisible };
  }
  return { ok: true, problems: [], lastFourVisible: text.lastFourVisible };
}

function fieldScore(fields) {
  return Object.values(fields.fields).filter(Boolean).length;
}

/**
 * @param {Blob} blob  photo already normalised by prepareDocumentImage()
 * @param {{ onProgress?: (stage: string) => void }} [options]
 * @returns {Promise<
 *   { status: 'masked', method: 'auto', blob: Blob, rotation: number, qrCodesMasked: number,
 *     lastFourVisible: boolean|null, ocr: object } |
 *   { status: 'needs_manual', reason: string, message: string, image: Blob, suggestions: object[],
 *     digits: string|null, ocr: object|null }
 * >}
 */
export async function secureAadhaarImage(blob, { onProgress } = {}) {
  const stage = (s) => onProgress?.(s);
  stage('Loading the text recognition engine');
  const source = await decode(blob);
  let recognizer = null;
  let chosen = null;
  let best = null;
  try {
    recognizer = await createRecognizer();
    // Upright layouts first (both modes), then the other orientations.
    search: for (const [rotation, layout] of ATTEMPTS) {
      await recognizer.setLayout(layout);
      stage(rotation === 0 && layout === 'block' ? 'Locating the Aadhaar number' : `Trying again (${rotation}°, ${layout} layout)`);
      const upright = drawRotated(source, rotation);
      const lines = await readCanvas(recognizer, upright);
      const located = locateAadhaarNumbers(lines);
      const parsed = parseAadhaarText(lines);
      const ocr = { ...parsed, overallConfidence: parsed.foundAny ? parsed.fieldConfidence : 0, provider: 'tesseract-local' };
      const attempt = { rotation, upright, located, ocr, score: located.occurrences.length * 10 + fieldScore(ocr) };
      if (located.confident) {
        chosen = attempt;
        break search;
      }
      if (!best || attempt.score > best.score) {
        if (best) releaseCanvas(best.upright);
        best = attempt;
      } else {
        releaseCanvas(upright);
      }
    }
    await recognizer.setLayout('block');

    if (!chosen) return await needsManual(best, best.located.reason, allMaskRects(best.located));

    stage('Masking the first 8 digits');
    const masked = cloneCanvas(chosen.upright);
    const numberRects = allMaskRects(chosen.located);
    fillRects(masked, numberRects);
    const qrRects = findQrRects(masked, { hide: true });
    assertMasked(masked, [...numberRects, ...qrRects]);

    stage('Checking the mask');
    const verification = await verifyCanvas(recognizer, masked, chosen.located.digits);
    if (!verification.ok) {
      releaseCanvas(masked);
      return await needsManual(chosen, verification.reason, [...numberRects, ...qrRects]);
    }

    const maskedBlob = await canvasToBlobJpeg(masked);
    releaseCanvas(masked);
    if (best) releaseCanvas(best.upright);
    releaseCanvas(chosen.upright);
    return {
      status: 'masked',
      method: 'auto',
      blob: markMasked(maskedBlob),
      rotation: chosen.rotation,
      qrCodesMasked: qrRects.length,
      lastFourVisible: verification.lastFourVisible,
      ocr: chosen.ocr,
    };
  } catch (error) {
    if (import.meta.env.DEV) console.warn('[masking] failed:', error?.message);
    const fallback = chosen ?? best;
    if (fallback) return needsManual(fallback, 'error', []);
    // Could not even draw the image: hand back the input for manual masking.
    return { status: 'needs_manual', reason: 'error', message: REASON_MESSAGES.error, rotation: 0, image: blob, suggestions: [], digits: null, ocr: null };
  } finally {
    if (recognizer) await recognizer.terminate().catch(() => {});
    if (typeof source.close === 'function') source.close();
  }
}

async function needsManual(attempt, reason, suggestions) {
  const qr = findQrRects(attempt.upright);
  const image = await canvasToBlobJpeg(attempt.upright, 0.92);
  releaseCanvas(attempt.upright);
  return {
    status: 'needs_manual',
    reason,
    message: REASON_MESSAGES[reason] ?? REASON_MESSAGES.error,
    rotation: attempt.rotation, // how the editor image was turned relative to the input
    image, // best-guess upright, UNMASKED — for the on-screen editor only; never marked as masked
    suggestions: [...suggestions, ...qr],
    digits: attempt.located.digits,
    ocr: attempt.ocr,
  };
}

/**
 * Applies administrator-drawn rectangles, then verifies the result with OCR
 * and QR detection. Only a verified result is registered as masked.
 * @param {Blob} imageBlob  upright image shown in the editor
 * @param {object[]} rects  rectangles in image pixels
 * @param {{ rotation?: number, digits?: string|null, onProgress?: (s: string) => void }} [options]
 */
export async function applyManualMask(imageBlob, rects, { rotation = 0, digits = null, onProgress } = {}) {
  if (!rects?.length) return { ok: false, problems: ['Draw at least one box over the first 8 digits.'] };
  const source = await decode(imageBlob);
  const canvas = drawRotated(source, rotation);
  if (typeof source.close === 'function') source.close();
  let recognizer = null;
  try {
    fillRects(canvas, rects);
    assertMasked(canvas, rects);
    onProgress?.('Checking the mask');
    recognizer = await createRecognizer();
    const verification = await verifyCanvas(recognizer, canvas, digits);
    if (!verification.ok) return { ok: false, problems: verification.problems };
    const blob = await canvasToBlobJpeg(canvas);
    return { ok: true, blob: markMasked(blob), lastFourVisible: verification.lastFourVisible };
  } finally {
    releaseCanvas(canvas);
    if (recognizer) await recognizer.terminate().catch(() => {});
  }
}
