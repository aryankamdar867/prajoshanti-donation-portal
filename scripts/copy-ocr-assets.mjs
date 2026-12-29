// Copies the Tesseract worker, WebAssembly engine and English model from
// node_modules into public/ocr so OCR runs fully self-hosted (no CDN).
// Runs automatically before `npm run dev` and `npm run build`.
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'ocr');

const copies = [
  [join(root, 'node_modules/tesseract.js/dist/worker.min.js'), join(out, 'worker.min.js')],
  [join(root, 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'), join(out, 'lang', 'eng.traineddata.gz')],
];

// LSTM-only engine builds (we always use OEM.LSTM_ONLY); the worker picks the
// best one the browser supports (relaxed SIMD → SIMD → plain).
const coreDir = join(root, 'node_modules/tesseract.js-core');
for (const file of readdirSync(coreDir)) {
  if (/^tesseract-core(-simd|-relaxedsimd)?-lstm\.wasm\.js$/.test(file)) {
    copies.push([join(coreDir, file), join(out, 'core', file)]);
  }
}

let copied = 0;
for (const [from, to] of copies) {
  if (!existsSync(from)) {
    console.error(`[ocr-assets] missing ${from} — run npm install`);
    process.exit(1);
  }
  mkdirSync(dirname(to), { recursive: true });
  if (!existsSync(to) || statSync(to).size !== statSync(from).size) {
    copyFileSync(from, to);
    copied += 1;
  }
}
console.log(`[ocr-assets] ${copies.length} files ready in public/ocr (${copied} updated)`);
