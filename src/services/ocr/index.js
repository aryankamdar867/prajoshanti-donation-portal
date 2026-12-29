// Aadhaar OCR service — the single entry point the UI uses.
//
// To switch to an authorised provider later, implement a module with the same
// `recognize(image, { onProgress })` contract (returning text lines with a
// 0-100 confidence) and change the import below. The parser and UI stay as is.
// Any replacement must keep Aadhaar images within approved infrastructure.
import * as provider from './tesseractProvider';
import { parseAadhaarText } from './aadhaarParser';
import { prepareImageForOcr } from '../../utils/image';

export const OCR_PROVIDER = provider.name;

/**
 * Reads candidate details from a photo of the front of an Aadhaar card.
 * Raw OCR text is parsed and then dropped — it is never returned, stored or
 * logged, because it contains the full Aadhaar number.
 *
 * @param {Blob} imageBlob
 * @param {{ onProgress?: (p: {status: string, progress: number}) => void, numberMasked?: boolean }} [options]
 */
export async function extractAadhaarDetails(imageBlob, { onProgress, numberMasked = false } = {}) {
  onProgress?.({ status: 'preparing image', progress: 0 });
  const canvas = await prepareImageForOcr(imageBlob);
  try {
    const result = await provider.recognize(canvas, { onProgress });
    const parsed = parseAadhaarText(result.lines, { numberMasked });
    // The page-level score is dragged down by Devanagari text the English model
    // cannot read, so report the confidence of the extracted values instead.
    return {
      ...parsed,
      overallConfidence: parsed.foundAny ? parsed.fieldConfidence : Math.round(result.confidence ?? 0),
      pageConfidence: Math.round(result.confidence ?? 0),
      provider: OCR_PROVIDER,
    };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
