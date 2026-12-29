import { verhoeffCheckDigit } from '../../src/utils/aadhaar';

/** Builds a checksum-valid (but fictitious) 12-digit Aadhaar-format number. */
export function makeAadhaar(prefix11) {
  if (!/^[2-9]\d{10}$/.test(prefix11)) throw new Error('need 11 digits starting 2-9');
  return prefix11 + verhoeffCheckDigit(prefix11);
}

/** Same number with the last digit changed, so it fails the checksum. */
export function breakChecksum(number) {
  const last = Number(number.at(-1));
  return number.slice(0, -1) + ((last + 1) % 10);
}
