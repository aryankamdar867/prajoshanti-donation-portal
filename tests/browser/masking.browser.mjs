// Real-browser test of the Aadhaar masking pipeline.
//
//   npm run test:browser
//
// Starts Vite, opens installed Google Chrome (or Microsoft Edge) headless via
// playwright-core, and runs src/services/masking on every fictitious specimen
// in tests/fixtures/masking (several layouts, 0/90/180/270° and tilted photos).
// For each masked result it checks, independently of the pipeline's own check:
//   * pixels: every one of the first 8 digit boxes is solid black, the last 4
//     still contain text, and any QR code is covered and no longer decodable;
//   * OCR (Tesseract in Node): the first 8 digits cannot be read back.
// It also checks the manual-masking path, the upload guard, and that
// low-confidence images are blocked rather than masked.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { createWorker, OEM } from 'tesseract.js';

const ROOT = join(import.meta.dirname, '..', '..');
const FIXTURES = join(ROOT, 'tests/fixtures/masking');
const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf8'));

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};

async function launch() {
  for (const channel of ['chrome', 'msedge']) {
    try {
      return await chromium.launch({ channel, headless: true });
    } catch {
      // try the next installed browser
    }
  }
  throw new Error('Google Chrome or Microsoft Edge must be installed to run browser tests.');
}

const server = await createServer({ root: ROOT, logLevel: 'error', server: { port: 5199, strictPort: false } });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('  page error:', e.message));
await page.goto(base);
await page.evaluate(async () => {
  window.__mask = await import('/src/services/masking/index.js');
  window.__img = await import('/src/utils/image.js');
  window.__svc = await import('/src/services/beneficiaryService.js');
});

const ocr = await createWorker('eng', OEM.LSTM_ONLY, {
  langPath: join(ROOT, 'node_modules/@tesseract.js-data/eng/4.0.0_best_int'),
  cacheMethod: 'none',
});

/** Runs in the page: pixel statistics inside (shrunken) boxes of an image. */
const PAGE_HELPERS = `
  window.__stats = async (blob, boxes) => {
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
    const ctx = c.getContext('2d'); ctx.drawImage(bmp, 0, 0);
    const out = boxes.map(([x0, y0, x1, y1]) => {
      const sx = (x1 - x0) * 0.2, sy = (y1 - y0) * 0.2;
      const X0 = Math.round(x0 + sx), Y0 = Math.round(y0 + sy), W = Math.max(1, Math.round(x1 - x0 - 2 * sx)), H = Math.max(1, Math.round(y1 - y0 - 2 * sy));
      const d = ctx.getImageData(X0, Y0, W, H).data; let s = 0, s2 = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) { const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; s += l; s2 += l * l; n++; }
      const mean = s / n; return { mean: Math.round(mean), std: Math.round(Math.sqrt(Math.max(0, s2 / n - mean * mean))) };
    });
    const size = [bmp.width, bmp.height]; bmp.close(); c.width = 0; return { size, out };
  };
  window.__toB64 = async (blob) => { const b = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
  window.__fromB64 = (b64, type = 'image/jpeg') => new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type });
`;
await page.evaluate(PAGE_HELPERS);

try {
  for (const fx of manifest) {
    const b64 = readFileSync(join(FIXTURES, fx.file)).toString('base64');
    const t0 = Date.now();
    const res = await page.evaluate(async ({ b64, fx }) => {
      const prepared = await window.__img.prepareDocumentImage(window.__fromB64(b64));
      const r = await window.__mask.secureAadhaarImage(prepared);
      if (r.status !== 'masked') {
        return { status: r.status, reason: r.reason, suggestions: r.suggestions.length, manualMarked: window.__mask.isMaskedImage(r.image) };
      }
      const boxes = fx.occurrences.flat();
      const stats = await window.__stats(r.blob, [...boxes, ...fx.qr]);
      // independent QR decode attempt on the output
      const { default: jsQR } = await import('/node_modules/.vite/deps/jsqr.js').catch(() => import('jsqr'));
      const bmp = await createImageBitmap(r.blob);
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
      const ctx = c.getContext('2d'); ctx.drawImage(bmp, 0, 0);
      const qrStill = Boolean(jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height));
      return {
        status: r.status, rotation: r.rotation, qrCodesMasked: r.qrCodesMasked, lastFourVisible: r.lastFourVisible,
        marked: window.__mask.isMaskedImage(r.blob), ocrNumber: r.ocr?.fields?.aadhaar_number ?? '',
        stats, qrStill, b64: await window.__toB64(r.blob),
      };
    }, { b64, fx });
    const ms = Date.now() - t0;
    const label = `${fx.file} (${fx.layout}, turned ${fx.turned}°)`;

    if (fx.expect === 'manual') {
      check(`${label}: blocked for manual masking`, res.status === 'needs_manual' && !res.manualMarked, `${res.status} / ${res.reason}`);
      continue;
    }
    if (res.status !== 'masked') {
      check(`${label}: masked automatically`, false, `${res.status} / ${res.reason}`);
      continue;
    }
    const n = fx.occurrences.length;
    const digitStats = res.stats.out.slice(0, n * 12);
    const qrStats = res.stats.out.slice(n * 12);
    const hidden = digitStats.filter((_, i) => i % 12 < 8);
    const shown = digitStats.filter((_, i) => i % 12 >= 8);
    const sizeOk = res.stats.size[0] === fx.uprightSize[0] && res.stats.size[1] === fx.uprightSize[1];
    const hiddenOk = hidden.every((s) => s.std <= 12 && s.mean <= 45);
    const shownOk = shown.every((s) => s.std >= 25);
    const qrOk = qrStats.every((s) => s.std <= 12) && !res.qrStill;
    const { data } = await ocr.recognize(Buffer.from(res.b64, 'base64'));
    const compact = data.text.replace(/[\s-]/g, '');
    const first8 = fx.number.slice(0, 8);
    const ocrLeak = compact.includes(first8) || compact.includes(fx.number.slice(4, 12)) || compact.includes(fx.number.slice(0, 4) + fx.number.slice(4, 8));
    check(
      `${label}: masked automatically`,
      res.marked && sizeOk && hiddenOk && shownOk && qrOk && !ocrLeak && res.ocrNumber.replace(/\s/g, '') === fx.number,
      `${ms} ms, rotation ${res.rotation}°, occurrences ${n}, QR masked ${res.qrCodesMasked}` +
        (sizeOk ? '' : `, upright size ${res.stats.size} ≠ ${fx.uprightSize}`) +
        (hiddenOk ? '' : `, first-8 boxes ${JSON.stringify(hidden)}`) +
        (shownOk ? '' : `, last-4 boxes ${JSON.stringify(shown)}`) +
        (qrOk ? '' : `, QR ${JSON.stringify(qrStats)} decodable=${res.qrStill}`) +
        (ocrLeak ? ', OCR CAN READ FIRST 8 DIGITS' : '') +
        (res.ocrNumber.replace(/\s/g, '') === fx.number ? '' : `, OCR number "${res.ocrNumber}"`),
    );
  }

  // ---------------------------------------------------------------- manual masking path
  const occluded = manifest.find((f) => f.expect === 'manual');
  const std = manifest.find((f) => f.file === 'standard-flat-0.jpg');
  const manual = await page.evaluate(async ({ sideB64, occB64, stdB64, occ, std }) => {
    const unionOf = (boxes, pad = 12) => ({
      x0: Math.min(...boxes.map((b) => b[0])) - pad, y0: Math.min(...boxes.map((b) => b[1])) - pad,
      x1: Math.max(...boxes.map((b) => b[2])) + pad, y1: Math.max(...boxes.map((b) => b[3])) + pad,
    });
    const out = {};
    // Blocked image → admin covers the first 8 digits → verified and accepted.
    const occPrepared = await window.__img.prepareDocumentImage(window.__fromB64(occB64));
    const blocked = await window.__mask.secureAadhaarImage(occPrepared);
    const firstEight = occ.occurrences[0].slice(0, 8);
    // The editor image is turned by blocked.rotation; turn it back to the
    // fixture's coordinates before drawing (the admin would use Rotate).
    const good = await window.__mask.applyManualMask(blocked.image, [unionOf(firstEight)], { rotation: (360 - blocked.rotation) % 360 });
    out.goodOk = good.ok;
    out.goodProblems = good.problems;
    out.blockedReason = blocked.reason;
    out.blockedRotation = blocked.rotation;
    out.goodMarked = good.ok && window.__mask.isMaskedImage(good.blob);
    if (good.ok) out.goodStats = (await window.__stats(good.blob, firstEight)).out;
    // Insufficient manual mask (only the first group) on a clear card → rejected.
    const stdPrepared = await window.__img.prepareDocumentImage(window.__fromB64(stdB64));
    const partial = await window.__mask.applyManualMask(stdPrepared, [unionOf(std.occurrences[0].slice(0, 4), 6)], { digits: std.number });
    out.partialOk = partial.ok;
    out.partialProblems = partial.problems;
    // Sideways photo, admin presses Rotate (270° clockwise = upright) and masks.
    const sidewaysPrepared = await window.__img.prepareDocumentImage(window.__fromB64(sideB64));
    const rotated = await window.__mask.applyManualMask(sidewaysPrepared, [unionOf(std.occurrences[0].slice(0, 8), 8)], { rotation: 270, digits: std.number });
    out.rotatedOk = rotated.ok;
    out.rotatedProblems = rotated.problems;
    if (rotated.ok) {
      const st = await window.__stats(rotated.blob, std.occurrences[0]);
      out.rotatedSize = st.size;
      out.rotatedFirst8 = st.out.slice(0, 8);
      out.rotatedLast4 = st.out.slice(8);
    }
    // No boxes → rejected.
    out.emptyOk = (await window.__mask.applyManualMask(stdPrepared, [])).ok;
    // Upload guard: an unmasked image is refused before any network call.
    try {
      await window.__svc.uploadAadhaarImage('00000000-0000-4000-8000-000000000000', stdPrepared);
      out.guard = 'uploaded';
    } catch (e) {
      out.guard = e.message;
    }
    return out;
  }, {
    sideB64: readFileSync(join(FIXTURES, 'standard-flat-90.jpg')).toString('base64'),
    occB64: readFileSync(join(FIXTURES, occluded.file)).toString('base64'),
    stdB64: readFileSync(join(FIXTURES, std.file)).toString('base64'),
    occ: occluded,
    std,
  });
  check(
    'manual mask covering the first 8 digits is verified and accepted',
    manual.goodOk && manual.goodMarked && manual.goodStats.every((s) => s.std <= 12),
    manual.goodOk
      ? `blocked first because: ${manual.blockedReason}; marked=${manual.goodMarked}; first-8 boxes ${JSON.stringify(manual.goodStats)}; editor rotation ${manual.blockedRotation}`
      : (manual.goodProblems ?? []).join(' '),
  );
  check('manual mask that leaves digits readable is rejected', manual.partialOk === false, (manual.partialProblems ?? []).join(' '));
  check(
    'manual mask after rotating a sideways photo lands on the digits',
    manual.rotatedOk && manual.rotatedSize[0] === std.uprightSize[0] && manual.rotatedFirst8.every((x) => x.std <= 12 && x.mean <= 45) && manual.rotatedLast4.every((x) => x.std >= 25),
    manual.rotatedOk ? `size ${manual.rotatedSize}` : (manual.rotatedProblems ?? []).join(' '),
  );
  check('manual mask with no boxes is rejected', manual.emptyOk === false);
  check('upload of an unmasked image is refused', /Upload blocked/.test(manual.guard), manual.guard);
} catch (error) {
  check('browser test run', false, error.stack?.split('\n').slice(0, 3).join(' | '));
} finally {
  await ocr.terminate();
  await browser.close();
  await server.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} browser checks passed`);
  process.exit(failed ? 1 : 0);
}
