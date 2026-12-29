// Pure helpers for beneficiary data: age, validation, payload shaping and
// search sanitising. Kept free of React/Supabase so they are easy to test.
import { aadhaarError } from './aadhaar';

const IST = 'Asia/Kolkata';

/** Today's date in India as YYYY-MM-DD (matches the database's today_ist()). */
export function todayIst(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Completed years between an ISO date of birth and an ISO reference date. */
export function ageFromDob(dob, reference = todayIst()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(reference ?? '')) return null;
  const [by, bm, bd] = dob.split('-').map(Number);
  const [ry, rm, rd] = reference.split('-').map(Number);
  let age = ry - by;
  if (rm < bm || (rm === bm && rd < bd)) age -= 1;
  return age >= 0 ? age : null;
}

export function isRealIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export const HUSBAND_NAME_NOT_APPLICABLE = new Set(['never_married']);

// Mirrors the database constraint beneficiaries_no_aadhaar_in_free_text.
const AADHAAR_LIKE = /(^|\D)\d{4}[ -]?\d{4}[ -]?\d{4}(\D|$)/;
export function containsAadhaarLikeNumber(text) {
  return AADHAAR_LIKE.test(String(text ?? ''));
}
const NO_AADHAAR_MESSAGE = 'Remove the 12-digit number — Aadhaar numbers must not be typed into this field';

export const EMPTY_BENEFICIARY = {
  full_name: '',
  date_of_birth: '',
  gender: 'female',
  address: '',
  aadhaar_number: '',
  mobile_number: '',
  has_disability: '',
  disability_details: '',
  household_members_count: '',
  husband_status: '',
  husband_name: '',
  remarks: '',
};

/** Section B: personal details (from OCR or manual entry). */
export function validatePersonal(values, { requireAadhaar = true, today = todayIst() } = {}) {
  const errors = {};
  const name = (values.full_name ?? '').trim();
  if (!name) errors.full_name = 'Full name is required';
  else if (name.length < 2 || name.length > 150) errors.full_name = 'Name must be 2–150 characters';
  else if (/\d/.test(name)) errors.full_name = 'Name should not contain digits';

  const dob = values.date_of_birth ?? '';
  if (!dob) errors.date_of_birth = 'Date of birth is required';
  else if (!isRealIsoDate(dob)) errors.date_of_birth = 'Enter a valid date';
  else if (dob > today) errors.date_of_birth = 'Date of birth cannot be in the future';
  else if (dob <= '1900-01-01' || ageFromDob(dob, today) > 120) errors.date_of_birth = 'Check the year of birth';

  if (!['female', 'male', 'other'].includes(values.gender)) errors.gender = 'Select a gender';

  const address = (values.address ?? '').trim();
  if (!address) errors.address = 'Address is required';
  else if (address.length < 5 || address.length > 500) errors.address = 'Address must be 5–500 characters';
  else if (containsAadhaarLikeNumber(address)) errors.address = NO_AADHAAR_MESSAGE;

  if (requireAadhaar) {
    const aadhaar = aadhaarError(values.aadhaar_number);
    if (aadhaar) errors.aadhaar_number = aadhaar;
  }
  return errors;
}

/** Section C: details entered manually by the administrator. */
export function validateHousehold(values) {
  const errors = {};
  const mobile = (values.mobile_number ?? '').replace(/\s/g, '');
  if (!mobile) errors.mobile_number = 'Mobile number is required';
  else if (!/^[6-9]\d{9}$/.test(mobile)) errors.mobile_number = 'Enter a 10-digit Indian mobile number (starts with 6–9)';

  if (values.has_disability !== 'yes' && values.has_disability !== 'no') {
    errors.has_disability = 'Select Yes or No';
  } else if (values.has_disability === 'yes') {
    const details = (values.disability_details ?? '').trim();
    if (!details) errors.disability_details = 'Describe the type of disability';
    else if (details.length > 500) errors.disability_details = 'Keep this under 500 characters';
    else if (containsAadhaarLikeNumber(details)) errors.disability_details = NO_AADHAAR_MESSAGE;
  }

  const household = String(values.household_members_count ?? '').trim();
  if (!household) errors.household_members_count = 'Number of household members is required';
  else if (!/^\d+$/.test(household) || Number(household) < 1 || Number(household) > 50) {
    errors.household_members_count = 'Enter a whole number from 1 to 50';
  }

  if (!values.husband_status) errors.husband_status = 'Select husband status';

  const husbandName = (values.husband_name ?? '').trim();
  if (husbandName && !HUSBAND_NAME_NOT_APPLICABLE.has(values.husband_status)) {
    if (husbandName.length < 2 || husbandName.length > 150) errors.husband_name = 'Name must be 2–150 characters';
    else if (/\d/.test(husbandName)) errors.husband_name = 'Name should not contain digits';
  }

  if ((values.remarks ?? '').length > 1000) errors.remarks = 'Keep remarks under 1000 characters';
  else if (containsAadhaarLikeNumber(values.remarks)) errors.remarks = NO_AADHAAR_MESSAGE;
  return errors;
}

export function validateRegistration(values, options) {
  return { ...validatePersonal(values, options), ...validateHousehold(values) };
}

/** Soft warnings that do not block saving. */
export function personalWarnings(values, today = todayIst()) {
  const warnings = {};
  const age = ageFromDob(values.date_of_birth, today);
  if (age !== null && age < 18) warnings.date_of_birth = `Age is ${age}. Confirm the date of birth is correct.`;
  if (values.gender && values.gender !== 'female') {
    warnings.gender = 'This programme registers women. Confirm the gender is correct.';
  }
  return warnings;
}

function clean(value) {
  const trimmed = (value ?? '').trim();
  return trimmed === '' ? null : trimmed;
}

/** Shapes form values into the columns an admin may edit. */
export function toEditablePatch(values) {
  const hasDisability = values.has_disability === 'yes';
  const husbandApplicable = !HUSBAND_NAME_NOT_APPLICABLE.has(values.husband_status);
  return {
    full_name: values.full_name.trim().replace(/\s+/g, ' '),
    date_of_birth: values.date_of_birth,
    gender: values.gender,
    address: values.address.trim(),
    mobile_number: values.mobile_number.replace(/\s/g, ''),
    has_disability: hasDisability,
    disability_details: hasDisability ? clean(values.disability_details) : null,
    household_members_count: Number(values.household_members_count),
    husband_status: values.husband_status,
    husband_name: husbandApplicable ? clean(values.husband_name) : null,
    remarks: clean(values.remarks),
  };
}

/** Converts a database row into editable form values. */
export function rowToFormValues(row) {
  return {
    ...EMPTY_BENEFICIARY,
    full_name: row.full_name ?? '',
    date_of_birth: row.date_of_birth ?? '',
    gender: row.gender ?? 'female',
    address: row.address ?? '',
    mobile_number: row.mobile_number ?? '',
    has_disability: row.has_disability ? 'yes' : 'no',
    disability_details: row.disability_details ?? '',
    household_members_count: row.household_members_count != null ? String(row.household_members_count) : '',
    husband_status: row.husband_status ?? '',
    husband_name: row.husband_name ?? '',
    remarks: row.remarks ?? '',
  };
}

/** Columns changed between two patches (for confirmation dialogs). */
export function changedFields(before, after) {
  return Object.keys(after).filter((key) => (before[key] ?? null) !== (after[key] ?? null));
}

/**
 * Makes free text safe to embed in a PostgREST `or=(...)` ilike filter:
 * removes characters with special meaning in the filter grammar or LIKE.
 */
export function sanitiseSearch(term) {
  return String(term ?? '')
    .replace(/[,()"'\\%*_:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}
