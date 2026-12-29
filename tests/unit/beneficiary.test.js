import { describe, expect, it } from 'vitest';
import {
  ageFromDob,
  changedFields,
  containsAadhaarLikeNumber,
  EMPTY_BENEFICIARY,
  personalWarnings,
  rowToFormValues,
  sanitiseSearch,
  todayIst,
  toEditablePatch,
  validateHousehold,
  validatePersonal,
  validateRegistration,
} from '../../src/utils/beneficiary';
import { makeAadhaar } from '../helpers/aadhaar';

const TODAY = '2026-12-08';

const complete = {
  ...EMPTY_BENEFICIARY,
  full_name: 'Sunita Devi',
  date_of_birth: '1971-03-15',
  gender: 'female',
  address: 'House 12, Ward 4, Rampur, Bihar 800001',
  aadhaar_number: makeAadhaar('34567890123'),
  mobile_number: '9876543210',
  has_disability: 'no',
  household_members_count: '5',
  husband_status: 'widowed',
  husband_name: 'Ramesh Kumar',
};

describe('ageFromDob', () => {
  it('counts completed years only', () => {
    expect(ageFromDob('1976-12-08', TODAY)).toBe(50);
    expect(ageFromDob('1976-12-09', TODAY)).toBe(49); // birthday tomorrow
    expect(ageFromDob('1975-12-09', TODAY)).toBe(50); // 51st birthday tomorrow → still 50 (not "above 50")
    expect(ageFromDob('2000-02-29', '2026-02-28')).toBe(25);
  });

  it('returns null for invalid or future dates', () => {
    expect(ageFromDob('', TODAY)).toBeNull();
    expect(ageFromDob('15/03/1971', TODAY)).toBeNull();
    expect(ageFromDob('2030-01-01', TODAY)).toBeNull();
  });

  it('todayIst uses India time, not UTC', () => {
    // 20:00 UTC on 7 Dec is 01:30 on 8 Dec in India.
    expect(todayIst(new Date('2026-12-07T20:00:00Z'))).toBe('2026-12-08');
  });
});

describe('validatePersonal', () => {
  it('passes a complete record', () => {
    expect(validatePersonal(complete, { today: TODAY })).toEqual({});
  });

  it('requires name, DOB, address and a valid Aadhaar number', () => {
    const errors = validatePersonal({ ...EMPTY_BENEFICIARY }, { today: TODAY });
    expect(Object.keys(errors).sort()).toEqual(['aadhaar_number', 'address', 'date_of_birth', 'full_name']);
  });

  it('rejects future, impossible and implausible dates', () => {
    expect(validatePersonal({ ...complete, date_of_birth: '2027-01-01' }, { today: TODAY }).date_of_birth).toMatch(/future/);
    expect(validatePersonal({ ...complete, date_of_birth: '1990-02-30' }, { today: TODAY }).date_of_birth).toMatch(/valid date/);
    expect(validatePersonal({ ...complete, date_of_birth: '1890-01-01' }, { today: TODAY }).date_of_birth).toMatch(/year/);
  });

  it('rejects digits in names and Aadhaar-like numbers in the address', () => {
    expect(validatePersonal({ ...complete, full_name: 'Sun1ta' }, { today: TODAY }).full_name).toBeTruthy();
    expect(validatePersonal({ ...complete, address: 'Village X, 2345 6789 0124' }, { today: TODAY }).address).toMatch(/12-digit/);
  });

  it('skips the Aadhaar number when editing', () => {
    expect(validatePersonal({ ...complete, aadhaar_number: '' }, { requireAadhaar: false, today: TODAY })).toEqual({});
  });
});

describe('validateHousehold', () => {
  it('passes a complete record', () => {
    expect(validateHousehold(complete)).toEqual({});
  });

  it('requires mobile, disability, household size and husband status', () => {
    const errors = validateHousehold(EMPTY_BENEFICIARY);
    expect(Object.keys(errors).sort()).toEqual(['has_disability', 'household_members_count', 'husband_status', 'mobile_number']);
  });

  it('validates the Indian mobile format', () => {
    expect(validateHousehold({ ...complete, mobile_number: '5876543210' }).mobile_number).toBeTruthy();
    expect(validateHousehold({ ...complete, mobile_number: '987654321' }).mobile_number).toBeTruthy();
  });

  it('requires disability details only when disability is Yes', () => {
    expect(validateHousehold({ ...complete, has_disability: 'yes' }).disability_details).toBeTruthy();
    expect(validateHousehold({ ...complete, has_disability: 'yes', disability_details: 'Locomotor, 60%' })).toEqual({});
  });

  it('bounds household size to whole numbers 1–50', () => {
    for (const bad of ['0', '51', '2.5', '-1', 'abc']) {
      expect(validateHousehold({ ...complete, household_members_count: bad }).household_members_count).toBeTruthy();
    }
  });

  it('treats every non-married status separately and allows husband name except when unmarried', () => {
    for (const status of ['married', 'widowed', 'divorced', 'separated', 'other']) {
      expect(validateHousehold({ ...complete, husband_status: status })).toEqual({});
    }
    // Unmarried: the name is ignored (and stripped from the payload), not an error.
    expect(validateHousehold({ ...complete, husband_status: 'never_married' })).toEqual({});
    expect(toEditablePatch({ ...complete, husband_status: 'never_married' }).husband_name).toBeNull();
  });

  it('blocks Aadhaar-like numbers in remarks', () => {
    expect(validateHousehold({ ...complete, remarks: 'Aadhaar 234567890124' }).remarks).toMatch(/12-digit/);
    expect(containsAadhaarLikeNumber('Call 9876543210')).toBe(false);
  });
});

describe('validateRegistration and warnings', () => {
  it('combines both sections', () => {
    expect(validateRegistration(complete, { today: TODAY })).toEqual({});
  });

  it('warns (does not block) for minors and non-female gender', () => {
    const warnings = personalWarnings({ ...complete, date_of_birth: '2012-01-01', gender: 'male' }, TODAY);
    expect(warnings.date_of_birth).toMatch(/Age is 14/);
    expect(warnings.gender).toBeTruthy();
  });
});

describe('payload helpers', () => {
  it('normalises values for the database', () => {
    const patch = toEditablePatch({ ...complete, full_name: '  Sunita   Devi ', has_disability: 'no', disability_details: 'stale', remarks: '  ' });
    expect(patch).toMatchObject({
      full_name: 'Sunita Devi',
      has_disability: false,
      disability_details: null,
      household_members_count: 5,
      remarks: null,
    });
    expect(patch).not.toHaveProperty('aadhaar_number');
  });

  it('round-trips a row and lists only changed columns', () => {
    const row = { ...toEditablePatch(complete), registration_status: 'active' };
    const values = rowToFormValues(row);
    expect(changedFields(toEditablePatch(values), toEditablePatch(values))).toEqual([]);
    expect(changedFields(toEditablePatch(values), toEditablePatch({ ...values, mobile_number: '9123456789' }))).toEqual(['mobile_number']);
  });

  it('sanitises search terms for PostgREST filters', () => {
    expect(sanitiseSearch('PRA-2026-00001')).toBe('PRA-2026-00001');
    expect(sanitiseSearch('a,b)or(id.eq.1')).toBe('a b or id.eq.1');
    expect(sanitiseSearch('100%_*"\'\\')).toBe('100');
    expect(sanitiseSearch('x'.repeat(200))).toHaveLength(80);
  });
});
