import { supabase, AADHAAR_BUCKET } from '../lib/supabase';
import { logAuditEvent } from './auditService';
import { isMaskedImage } from './masking/registry';
import { normaliseAadhaar } from '../utils/aadhaar';
import { sanitiseSearch, todayIst } from '../utils/beneficiary';
import { AADHAAR_URL_TTL_SECONDS, BENEFICIARY_PAGE_SIZE, CONSENT_VERSION } from '../utils/constants';

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

// Never select aadhaar_dedup_hash or submission_id: the UI has no use for them.
const LIST_COLUMNS =
  'id, beneficiary_code, full_name, date_of_birth, has_disability, household_members_count, husband_status, registration_date, registration_status';

const PROFILE_COLUMNS = [
  'id', 'beneficiary_code', 'full_name', 'date_of_birth', 'gender', 'address',
  'masked_aadhaar_number', 'aadhaar_image_path', 'mobile_number', 'has_disability',
  'disability_details', 'household_members_count', 'husband_status', 'husband_name',
  'remarks', 'registration_date', 'registration_status', 'consent_recorded_at',
  'consent_version', 'ocr_assisted', 'aadhaar_image_masking', 'created_at', 'updated_at',
].join(', ');

export class DuplicateBeneficiaryError extends Error {
  constructor(message, existingCode) {
    super(message);
    this.name = 'DuplicateBeneficiaryError';
    this.existingCode = existingCode || null;
  }
}

/** Converts a PostgREST/Postgres error into a user-facing Error. */
function toFriendlyError(error, fallback = 'The request failed.') {
  if (!error) return new Error(fallback);
  if (error.code === 'PJ001') return new DuplicateBeneficiaryError(error.message, error.details);
  if (error.code === 'PJ002') return new DuplicateBeneficiaryError(error.message);
  if (error.code === '42501') return new Error('You are not authorised to perform this action.');
  if (error.code === '23514') return new Error('One of the values failed a database validation rule. Review the form and try again.');
  if (error.code === 'PGRST202' || error.code === '42883') {
    return new Error('The registration function is missing. Apply database migration 005 in Supabase.');
  }
  const friendly = new Error(error.message || fallback);
  friendly.code = error.code;
  return friendly;
}

/** RFC 4122 v4 UUID; works on plain-HTTP LAN addresses where randomUUID is unavailable. */
export function newSubmissionId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function aadhaarImagePath(submissionId, year = todayIst().slice(0, 4)) {
  return `beneficiaries/${year}/${submissionId}.jpg`;
}

export const MASKING_METHODS = ['auto', 'manual'];

/**
 * Uploads the MASKED JPEG to the PRIVATE bucket. Returns the object path.
 * Refuses any image that has not been through masking and verification
 * (see services/masking), so an unmasked photo can never be uploaded.
 */
export async function uploadAadhaarImage(submissionId, blob) {
  if (!isMaskedImage(blob)) {
    throw new Error('Upload blocked: the Aadhaar photo has not been masked. Capture the photo again.');
  }
  const path = aadhaarImagePath(submissionId);
  const { error } = await requireClient()
    .storage.from(AADHAAR_BUCKET)
    .upload(path, blob, { contentType: 'image/jpeg', upsert: true, cacheControl: '0' });
  if (error) throw new Error(`The Aadhaar document could not be uploaded securely: ${error.message}`);
  return path;
}

/**
 * Removes an uploaded image that no beneficiary references (e.g. after a
 * failed registration). The storage policy refuses to delete linked images,
 * so this is always safe to attempt. Best-effort.
 */
export async function removeUnreferencedImage(path) {
  if (!path) return;
  const { error } = await requireClient().storage.from(AADHAAR_BUCKET).remove([path]);
  if (error && import.meta.env.DEV) console.warn('[storage] cleanup skipped:', error.message);
}

/**
 * Registers a beneficiary through the database function, which assigns the
 * beneficiary ID, validates everything server-side and is idempotent per
 * submissionId. The full Aadhaar number is sent over TLS only to be masked
 * and (if enabled) HMAC'd by the database; it is never stored.
 */
export async function registerBeneficiary(values, { submissionId, imagePath, ocrAssisted, imageMasking }) {
  if (!MASKING_METHODS.includes(imageMasking)) {
    throw new Error('Registration blocked: the Aadhaar photo masking method is missing.');
  }
  const hasDisability = values.has_disability === 'yes';
  const { data, error } = await requireClient().rpc('register_beneficiary', {
    p_submission_id: submissionId,
    p_full_name: values.full_name.trim().replace(/\s+/g, ' '),
    p_date_of_birth: values.date_of_birth,
    p_gender: values.gender,
    p_address: values.address.trim(),
    p_aadhaar_number: normaliseAadhaar(values.aadhaar_number),
    p_aadhaar_image_path: imagePath,
    p_mobile_number: values.mobile_number.replace(/\s/g, ''),
    p_has_disability: hasDisability,
    p_disability_details: hasDisability ? values.disability_details.trim() : null,
    p_household_members_count: Number(values.household_members_count),
    p_husband_status: values.husband_status,
    p_husband_name: values.husband_name?.trim() || null,
    p_remarks: values.remarks?.trim() || null,
    p_consent_confirmed: true,
    p_consent_version: CONSENT_VERSION,
    p_ocr_assisted: Boolean(ocrAssisted),
    p_image_masking: imageMasking,
  });
  if (error) throw toFriendlyError(error, 'Registration failed.');
  return data;
}

/** Server-side keyed-HMAC duplicate check. Returns { enabled, duplicate, beneficiary_code }. */
export async function checkAadhaarDuplicate(aadhaarNumber) {
  const { data, error } = await requireClient().rpc('check_aadhaar_duplicate', {
    p_aadhaar_number: normaliseAadhaar(aadhaarNumber),
  });
  if (error) throw toFriendlyError(error, 'Duplicate check failed.');
  return data ?? { enabled: false, duplicate: false };
}

const normaliseName = (name) => String(name ?? '').toLowerCase().replace(/[^a-z]/g, '');

/** Existing beneficiaries with the same date of birth and (normalised) name. */
export async function findPossibleDuplicates({ full_name, date_of_birth }) {
  if (!full_name || !date_of_birth) return [];
  const { data, error } = await requireClient()
    .from('beneficiaries')
    .select('id, beneficiary_code, full_name, registration_status')
    .eq('date_of_birth', date_of_birth)
    .limit(50);
  if (error) throw toFriendlyError(error);
  const target = normaliseName(full_name);
  return (data ?? []).filter((row) => normaliseName(row.full_name) === target);
}

/**
 * Paginated, filtered beneficiary list.
 * @param {{search?: string, disability?: ''|'yes'|'no', husbandStatus?: string,
 *          status?: string, dateFrom?: string, dateTo?: string, page?: number, pageSize?: number}} params
 */
export async function listBeneficiaries({
  search = '',
  disability = '',
  husbandStatus = '',
  status = '',
  dateFrom = '',
  dateTo = '',
  page = 1,
  pageSize = BENEFICIARY_PAGE_SIZE,
} = {}) {
  let query = requireClient().from('beneficiaries').select(LIST_COLUMNS, { count: 'exact' });

  const term = sanitiseSearch(search);
  if (term) query = query.or(`beneficiary_code.ilike.*${term}*,full_name.ilike.*${term}*`);
  if (disability === 'yes') query = query.eq('has_disability', true);
  if (disability === 'no') query = query.eq('has_disability', false);
  if (husbandStatus) query = query.eq('husband_status', husbandStatus);
  if (status) query = query.eq('registration_status', status);
  if (dateFrom) query = query.gte('registration_date', dateFrom);
  if (dateTo) query = query.lte('registration_date', dateTo);

  const from = (Math.max(1, page) - 1) * pageSize;
  const { data, error, count } = await query
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, from + pageSize - 1);
  if (error) throw toFriendlyError(error, 'Could not load beneficiaries.');
  return { rows: data ?? [], total: count ?? 0 };
}

export async function getBeneficiary(id) {
  const { data, error } = await requireClient().from('beneficiaries').select(PROFILE_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw toFriendlyError(error, 'Could not load the beneficiary.');
  return data;
}

/** Age and priority category computed by the database (same rules the lottery will use). */
export async function getBeneficiaryEligibility(id) {
  const { data, error } = await requireClient()
    .from('beneficiary_eligibility')
    .select('age_years, priority_category, is_eligible')
    .eq('id', id)
    .maybeSingle();
  if (error) throw toFriendlyError(error);
  return data;
}

/**
 * Updates editable columns. The database trigger records the names of the
 * changed columns in audit_logs (never the values).
 */
export async function updateBeneficiary(id, patch) {
  const { data, error } = await requireClient()
    .from('beneficiaries')
    .update(patch)
    .eq('id', id)
    .select(PROFILE_COLUMNS)
    .single();
  if (error) throw toFriendlyError(error, 'Could not save changes.');
  return data;
}

export async function getBeneficiaryActivity(id, limit = 20) {
  const { data, error } = await requireClient()
    .from('audit_logs')
    .select('id, action, details, created_at')
    .eq('entity_type', 'beneficiaries')
    .eq('entity_id', id)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw toFriendlyError(error);
  return data ?? [];
}

/**
 * Creates a short-lived signed URL for an Aadhaar document and records the
 * access in the audit log. Public URLs are never used.
 */
export async function getAadhaarDocumentUrl({ path, beneficiaryId, adminId }) {
  if (!path) throw new Error('No Aadhaar document is stored for this beneficiary.');
  const { data, error } = await requireClient()
    .storage.from(AADHAAR_BUCKET)
    .createSignedUrl(path, AADHAAR_URL_TTL_SECONDS);
  if (error) throw new Error(`The document could not be opened: ${error.message}`);
  logAuditEvent({
    adminId,
    action: 'view_aadhaar_document',
    entityType: 'beneficiaries',
    entityId: beneficiaryId,
    details: { ttl_seconds: AADHAAR_URL_TTL_SECONDS },
  });
  return { url: data.signedUrl, expiresAt: Date.now() + AADHAAR_URL_TTL_SECONDS * 1000 };
}
