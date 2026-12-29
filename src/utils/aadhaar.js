// Aadhaar number helpers. These run only in memory; the full number is never
// logged, persisted in browser storage or stored in the database.

// Verhoeff checksum tables (Aadhaar's last digit is a Verhoeff check digit).
const D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];
const INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];

export function verhoeffValid(digits) {
  if (!/^\d+$/.test(digits ?? '')) return false;
  let c = 0;
  const reversed = digits.split('').reverse();
  for (let i = 0; i < reversed.length; i += 1) {
    c = D[c][P[i % 8][Number(reversed[i])]];
  }
  return c === 0;
}

/** Check digit to append to `digits` so the result passes verhoeffValid. */
export function verhoeffCheckDigit(digits) {
  let c = 0;
  const reversed = digits.split('').reverse();
  for (let i = 0; i < reversed.length; i += 1) {
    c = D[c][P[(i + 1) % 8][Number(reversed[i])]];
  }
  return INV[c];
}

/** Strips spaces and hyphens. Does not validate. */
export function normaliseAadhaar(value) {
  return String(value ?? '').replace(/[\s-]/g, '');
}

/**
 * Returns null if the value is a structurally valid Aadhaar number, otherwise
 * a user-facing error message. Aadhaar numbers are 12 digits, never start with
 * 0 or 1, and end with a Verhoeff check digit.
 */
export function aadhaarError(value) {
  const digits = normaliseAadhaar(value);
  if (!digits) return 'Aadhaar number is required';
  if (!/^\d+$/.test(digits)) return 'Use digits only';
  if (digits.length !== 12) return 'Aadhaar number must have 12 digits';
  if (/^[01]/.test(digits)) return 'Aadhaar numbers do not start with 0 or 1';
  if (!verhoeffValid(digits)) return 'This number fails the Aadhaar checksum — check each digit against the card';
  return null;
}

export function isValidAadhaar(value) {
  return aadhaarError(value) === null;
}

/** "XXXX XXXX 1234" — the only form ever displayed or stored. */
export function maskAadhaar(value) {
  const digits = normaliseAadhaar(value);
  if (digits.length < 4) return '';
  return `XXXX XXXX ${digits.slice(-4)}`;
}

/** Groups digits as the card does ("1234 5678 9012") while typing. */
export function formatAadhaarInput(value) {
  const digits = normaliseAadhaar(value).replace(/\D/g, '').slice(0, 12);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}
