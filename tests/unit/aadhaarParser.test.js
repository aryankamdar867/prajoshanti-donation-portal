import { describe, expect, it } from 'vitest';
import { parseAadhaarText } from '../../src/services/ocr/aadhaarParser';
import { breakChecksum, makeAadhaar } from '../helpers/aadhaar';

const TODAY = '2026-12-08';
const NUMBER = makeAadhaar('45678901234');
const spaced = (n) => n.replace(/(\d{4})(?=\d)/g, '$1 ');
const lines = (texts, confidence = 90) => texts.map((text) => ({ text, confidence }));

describe('parseAadhaarText — current card layout', () => {
  const ocr = lines([
    'GOVERNMENT OF INDIA',
    '~ meer ae',                    // Devanagari read as junk by the English model
    'Meena Kumari',
    'fs fafa / DOB : 14/08/1968',
    'afear / FEMALE',
    spaced(NUMBER),
    'Aadhaar - Aam Aadmi ka Adhikar',
  ]);

  it('extracts name, DOB, gender and number', () => {
    const result = parseAadhaarText(ocr, { today: TODAY });
    expect(result.fields).toMatchObject({
      full_name: 'Meena Kumari',
      date_of_birth: '1968-08-14',
      gender: 'female',
      aadhaar_number: spaced(NUMBER),
    });
    expect(result.lowConfidence).toEqual([]);
    expect(result.foundAny).toBe(true);
  });

  it('notes that the address is on the back of the card', () => {
    const result = parseAadhaarText(ocr, { today: TODAY });
    expect(result.fields.address).toBe('');
    expect(result.warnings.join(' ')).toMatch(/address is printed on the back/i);
  });

  it('title-cases names printed in capitals', () => {
    const result = parseAadhaarText(lines(['Government of India', 'SAVITA BAI', 'DOB: 01/01/1960', 'FEMALE']), { today: TODAY });
    expect(result.fields.full_name).toBe('Savita Bai');
  });
});

describe('parseAadhaarText — difficult input', () => {
  it('handles year-of-birth-only cards without inventing a date', () => {
    const result = parseAadhaarText(lines(['Government of India', 'Kamla Devi', 'Year of Birth : 1955', 'Female']), { today: TODAY });
    expect(result.fields.date_of_birth).toBe('');
    expect(result.warnings.join(' ')).toMatch(/Only the year of birth \(1955\)/);
  });

  it('ignores the 16-digit VID and picks the Aadhaar number', () => {
    const result = parseAadhaarText(
      lines(['Rekha', 'DOB: 02/02/1980', 'FEMALE', spaced(NUMBER), 'VID : 9123 4567 8901 2345']),
      { today: TODAY },
    );
    expect(result.fields.aadhaar_number).toBe(spaced(NUMBER));
  });

  it('does not take 12 digits out of a 16-digit number on an unlabelled line', () => {
    const result = parseAadhaarText(lines(['Rekha', 'DOB: 02/02/1980', '9123 4567 8901 2345']), { today: TODAY });
    expect(result.fields.aadhaar_number).toBe('');
  });

  it('repairs common letter/digit confusions in the number', () => {
    const garbled = spaced(NUMBER).replace(/0/g, 'O').replace(/1/g, 'l');
    const result = parseAadhaarText(lines(['Rekha', 'DOB: 02/02/1980', garbled]), { today: TODAY });
    expect(result.fields.aadhaar_number).toBe(spaced(NUMBER));
  });

  it('flags a number that fails the checksum as low confidence', () => {
    const bad = breakChecksum(NUMBER);
    const result = parseAadhaarText(lines(['Rekha', 'DOB: 02/02/1980', spaced(bad)]), { today: TODAY });
    expect(result.fields.aadhaar_number).toBe(spaced(bad));
    expect(result.lowConfidence).toContain('aadhaar_number');
    expect(result.warnings.join(' ')).toMatch(/fails the checksum/);
  });

  it('marks fields from low-confidence lines', () => {
    const result = parseAadhaarText(
      [
        { text: 'Government of India', confidence: 95 },
        { text: 'Anjali Verma', confidence: 41 },
        { text: 'DOB: 10/10/1975', confidence: 88 },
        { text: 'FEMALE', confidence: 93 },
      ],
      { today: TODAY },
    );
    expect(result.fields.full_name).toBe('Anjali Verma');
    expect(result.lowConfidence).toEqual(['full_name']);
  });

  it('rejects impossible or future dates instead of guessing', () => {
    const future = parseAadhaarText(lines(['Rekha', 'DOB: 01/01/2030']), { today: TODAY });
    expect(future.fields.date_of_birth).toBe('');
    const impossible = parseAadhaarText(lines(['Rekha', 'DOB: 31/02/1980']), { today: TODAY });
    expect(impossible.fields.date_of_birth).toBe('');
  });

  it('does not mistake an issue date for the date of birth', () => {
    const result = parseAadhaarText(lines(['Rekha', 'Issue Date: 12/03/2019']), { today: TODAY });
    expect(result.fields.date_of_birth).toBe('');
  });

  it('reads an address block when one is present (back side / e-Aadhaar)', () => {
    const result = parseAadhaarText(
      lines(['Address:', 'W/O: Mohan Lal, House No 21,', 'Gandhi Nagar, Indore,', 'Madhya Pradesh - 452001', spaced(NUMBER)]),
      { today: TODAY },
    );
    expect(result.fields.address).toBe('W/O: Mohan Lal, House No 21, Gandhi Nagar, Indore, Madhya Pradesh - 452001');
    expect(result.fields.full_name).toBe(''); // relation line is not a name
  });

  it('returns empty fields with warnings for unreadable images', () => {
    const result = parseAadhaarText(lines(['~~ ##', '...']), { today: TODAY });
    expect(result.foundAny).toBe(false);
    expect(result.warnings.length).toBeGreaterThanOrEqual(4);
  });

  it('handles empty input', () => {
    expect(parseAadhaarText([], { today: TODAY }).foundAny).toBe(false);
    expect(parseAadhaarText(undefined, { today: TODAY }).foundAny).toBe(false);
  });
});
