// Browser image helpers for Aadhaar document capture. Everything happens
// locally on a <canvas>; images are never sent anywhere except the private
// Supabase bucket on final submission.

export const MAX_INPUT_BYTES = 15 * 1024 * 1024; // what we accept from the device
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // the bucket's limit
const MAX_DIMENSION = 2000;

export class ImageProcessingError extends Error {}

/** Decodes a Blob into something drawable, honouring EXIF orientation. */
export async function decode(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch {
      // fall through to <img> decoding (e.g. formats only Safari's <img> understands)
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new ImageProcessingError('Could not encode the image.'))), type, quality);
  });
}

/**
 * Validates and normalises a captured/uploaded photo into a JPEG of at most
 * 2000px on the long edge and under 5 MB. Re-encoding through a canvas also
 * strips EXIF metadata such as GPS location and camera details.
 */
export async function prepareDocumentImage(file) {
  if (!file) throw new ImageProcessingError('No image selected.');
  if (file.type && !file.type.startsWith('image/')) {
    throw new ImageProcessingError('Choose an image file (JPEG, PNG, WebP or HEIC).');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new ImageProcessingError('The image is larger than 15 MB. Choose a smaller photo.');
  }

  let source;
  try {
    source = await decode(file);
  } catch {
    throw new ImageProcessingError('This image could not be opened. Try a JPEG or PNG photo.');
  }

  const width = source.width;
  const height = source.height;
  if (!width || !height) throw new ImageProcessingError('The image appears to be empty.');
  if (Math.min(width, height) < 400) {
    throw new ImageProcessingError('The photo resolution is too low to read. Move closer or use a sharper photo.');
  }

  const scale = Math.min(1, MAX_DIMENSION / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  if (typeof source.close === 'function') source.close();

  let quality = 0.9;
  let blob = await canvasToBlob(canvas, 'image/jpeg', quality);
  while (blob.size > MAX_UPLOAD_BYTES && quality > 0.5) {
    quality -= 0.1;
    blob = await canvasToBlob(canvas, 'image/jpeg', quality);
  }
  canvas.width = 0;
  canvas.height = 0;
  if (blob.size > MAX_UPLOAD_BYTES) {
    throw new ImageProcessingError('The image is still larger than 5 MB after compression.');
  }
  return blob;
}

export function canvasToBlobJpeg(canvas, quality = 0.9) {
  return canvasToBlob(canvas, 'image/jpeg', quality);
}

/** Releases a canvas's pixel buffer immediately. */
export function releaseCanvas(canvas) {
  if (canvas) {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** Draws `source` rotated clockwise by 0/90/180/270 degrees onto a new canvas. */
export function drawRotated(source, rotation = 0) {
  const quarter = ((rotation % 360) + 360) % 360;
  const sideways = quarter === 90 || quarter === 270;
  const canvas = document.createElement('canvas');
  canvas.width = sideways ? source.height : source.width;
  canvas.height = sideways ? source.width : source.height;
  const ctx = canvas.getContext('2d');
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((quarter * Math.PI) / 180);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  // Reset, so later drawing on this canvas uses plain pixel coordinates.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return canvas;
}

/**
 * Produces a high-contrast greyscale canvas for OCR. Upscales small images
 * because Tesseract reads text best at roughly 30px character height.
 * Returns the canvas and the scale factor relative to `source`.
 */
export function toOcrCanvas(source) {
  const targetWidth = Math.min(2400, Math.max(1600, source.width));
  const scale = targetWidth / source.width;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(source.width * scale);
  canvas.height = Math.round(source.height * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);

  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = image;
  let min = 255;
  let max = 0;
  for (let i = 0; i < data.length; i += 4) {
    const grey = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    data[i] = grey;
    if (grey < min) min = grey;
    if (grey > max) max = grey;
  }
  const range = Math.max(1, max - min);
  for (let i = 0; i < data.length; i += 4) {
    const stretched = ((data[i] - min) / range) * 255;
    data[i] = stretched;
    data[i + 1] = stretched;
    data[i + 2] = stretched;
  }
  ctx.putImageData(image, 0, 0);
  return { canvas, scale };
}

/** Greyscale OCR canvas from an image Blob. */
export async function prepareImageForOcr(blob) {
  const source = await decode(blob);
  try {
    return toOcrCanvas(source).canvas;
  } finally {
    if (typeof source.close === 'function') source.close();
  }
}
