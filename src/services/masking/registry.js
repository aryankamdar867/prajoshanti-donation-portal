// Tracks which in-memory image Blobs have been through Aadhaar masking and
// verification. The upload service refuses anything not registered here, so
// an unmasked photo cannot be uploaded by mistake. Held weakly: entries vanish
// when the Blob is garbage-collected.
const masked = new WeakSet();

export function markMasked(blob) {
  masked.add(blob);
  return blob;
}

export function isMaskedImage(blob) {
  return Boolean(blob) && masked.has(blob);
}
