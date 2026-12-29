import { describe, expect, it } from 'vitest';
import {
  aadhaarError,
  formatAadhaarInput,
  isValidAadhaar,
  maskAadhaar,
  normaliseAadhaar,
  verhoeffCheckDigit,
  verhoeffValid,
} from '../../src/utils/aadhaar';
import { breakChecksum, makeAadhaar } from '../helpers/aadhaar';

describe('Verhoeff checksum', () => {
  it('accepts published Verhoeff examples', () => {
    expect(verhoeffValid('2363')).toBe(true); // classic example: 236 → check digit 3
    expect(verhoeffCheckDigit('236')).toBe(3);
    expect(verhoeffValid('2364')).toBe(false);
  });

  it('generated numbers validate and single-digit errors are caught', () => {
    const number = makeAadhaar('23456789012');
    expect(verhoeffValid(number)).toBe(true);
    expect(verhoeffValid(breakChecksum(number))).toBe(false);
    // Adjacent transposition is also detected by Verhoeff.
    const swapped = number[1] + number[0] + number.slice(2);
    expect(verhoeffValid(swapped)).toBe(false);
  });
});

describe('aadhaarError', () => {
  const valid = makeAadhaar('98765432101');

  it('accepts a valid number with or without spaces', () => {
    expect(aadhaarError(valid)).toBeNull();
    expect(aadhaarError(formatAadhaarInput(valid))).toBeNull();
    expect(isValidAadhaar(`${valid.slice(0, 4)}-${valid.slice(4, 8)}-${valid.slice(8)}`)).toBe(true);
  });

  it('rejects missing, short, non-numeric, 0/1-prefixed and checksum-invalid numbers', () => {
    expect(aadhaarError('')).toMatch(/required/);
    expect(aadhaarError('12345')).toMatch(/digits only|12 digits/);
    expect(aadhaarError('2345678901')).toMatch(/12 digits/);
    expect(aadhaarError('23456789O123')).toMatch(/digits only/);
    expect(aadhaarError(makeAadhaar('23456789012').replace(/^2/, '1'))).toMatch(/start with 0 or 1/);
    expect(aadhaarError(breakChecksum(valid))).toMatch(/checksum/);
  });
});

describe('masking and formatting', () => {
  it('masks all but the last four digits', () => {
    expect(maskAadhaar('2345 6789 0124')).toBe('XXXX XXXX 0124');
    expect(maskAadhaar('12')).toBe('');
  });

  it('formats input in groups of four and caps at 12 digits', () => {
    expect(formatAadhaarInput('234567890124999')).toBe('2345 6789 0124');
    expect(formatAadhaarInput('23ab45')).toBe('2345');
    expect(normaliseAadhaar(' 2345 6789-0124 ')).toBe('234567890124');
  });
});
