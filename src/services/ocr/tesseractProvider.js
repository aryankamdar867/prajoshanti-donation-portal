// Local, in-browser OCR using Tesseract (WebAssembly).
//
// Privacy: the image is processed entirely on this device. The engine,
// worker script and English language model are served from this app's own
// origin (/ocr/*, copied from node_modules by scripts/copy-ocr-assets.mjs),
// so no third-party server is contacted and no image ever leaves the browser.

const ASSET_BASE = `${import.meta.env.BASE_URL}ocr`;

export const name = 'tesseract-local';

function box(bbox) {
  return bbox ? { x0: bbox.x0, y0: bbox.y0, x1: bbox.x1, y1: bbox.y1 } : null;
}

/** Flattens Tesseract's block tree into lines → words → symbols with boxes. */
function toLines(data) {
  const lines = [];
  for (const block of data.blocks ?? []) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) {
        lines.push({
          text: line.text,
          confidence: line.confidence,
          bbox: box(line.bbox),
          words: (line.words ?? []).map((word) => ({
            text: word.text,
            confidence: word.confidence,
            bbox: box(word.bbox),
            symbols: (word.symbols ?? []).map((symbol) => ({
              text: symbol.text,
              confidence: symbol.confidence,
              bbox: box(symbol.bbox),
            })),
          })),
        });
      }
    }
  }
  if (!lines.length && data.text) {
    data.text.split('\n').forEach((text) => lines.push({ text, confidence: data.confidence, words: [] }));
  }
  return lines;
}

/**
 * Starts one OCR engine that can read several images (e.g. the same card at
 * different orientations) before being terminated.
 * @returns {Promise<{ recognize: (image) => Promise<{lines, confidence}>, terminate: () => Promise<void> }>}
 */
export async function createRecognizer({ onProgress } = {}) {
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  const worker = await createWorker('eng', OEM.LSTM_ONLY, {
    workerPath: `${ASSET_BASE}/worker.min.js`,
    corePath: `${ASSET_BASE}/core`,
    langPath: `${ASSET_BASE}/lang`,
    workerBlobURL: false,
    logger: (message) => {
      if (onProgress && typeof message.progress === 'number') {
        onProgress({ status: message.status, progress: message.progress });
      }
    },
  });
  // SINGLE_BLOCK reads cards photographed on busy backgrounds far more
  // reliably than AUTO, whose layout analysis can discard the whole card.
  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
    preserve_interword_spaces: '1',
  });
  return {
    /** 'block' (default) or 'auto' page segmentation. */
    async setLayout(layout) {
      await worker.setParameters({ tessedit_pageseg_mode: layout === 'auto' ? PSM.AUTO : PSM.SINGLE_BLOCK });
    },
    async recognize(image) {
      const { data } = await worker.recognize(image, {}, { text: true, blocks: true });
      return { lines: toLines(data), confidence: data.confidence ?? 0 };
    },
    async terminate() {
      // Frees the worker and its copies of every image it was given.
      await worker.terminate();
    },
  };
}

/** One-shot convenience wrapper. */
export async function recognize(image, { onProgress } = {}) {
  const recognizer = await createRecognizer({ onProgress });
  try {
    return await recognizer.recognize(image);
  } finally {
    await recognizer.terminate();
  }
}
