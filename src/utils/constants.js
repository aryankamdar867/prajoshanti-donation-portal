export const APP_NAME = 'Prajoshanti';
export const APP_SUBTITLE = 'Beneficiary & Ration Portal';

export const LOTTERY_TARGET = 200;

export const REGISTRATION_STATUS = {
  pending_verification: { label: 'Pending verification', tone: 'amber' },
  active: { label: 'Active', tone: 'green' },
  inactive: { label: 'Inactive', tone: 'slate' },
  rejected: { label: 'Rejected', tone: 'red' },
  archived: { label: 'Archived', tone: 'slate' },
};

export const DRAW_STATUS = {
  draft: { label: 'Draft', tone: 'slate' },
  completed: { label: 'Completed', tone: 'blue' },
  finalised: { label: 'Finalised', tone: 'green' },
  cancelled: { label: 'Cancelled', tone: 'red' },
};

export const GENDER_OPTIONS = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'other', label: 'Other / Transgender' },
];

// 'never_married' is the database value for "Unmarried". 'deserted' predates
// Phase 2; it is kept so existing records still display and can be edited.
export const HUSBAND_STATUS_OPTIONS = [
  { value: 'married', label: 'Married' },
  { value: 'widowed', label: 'Widowed' },
  { value: 'divorced', label: 'Divorced' },
  { value: 'separated', label: 'Separated' },
  { value: 'never_married', label: 'Unmarried' },
  { value: 'other', label: 'Other' },
];

export const HUSBAND_STATUS_LABELS = {
  ...Object.fromEntries(HUSBAND_STATUS_OPTIONS.map((option) => [option.value, option.label])),
  deserted: 'Deserted',
};

export const GENDER_LABELS = Object.fromEntries(GENDER_OPTIONS.map((option) => [option.value, option.label]));

export const CONSENT_VERSION = '2026-12-v1';

export const CONSENT_STATEMENTS = [
  'The beneficiary has been told, in a language she understands, that her Aadhaar card is being photographed to verify her identity for the Prajoshanti ration programme, and she has agreed.',
  'The photograph will be stored privately, viewed only by the authorised administrator, and not shared with anyone else.',
  'Only the last four digits of the Aadhaar number are stored. No fingerprints, iris scans or other biometric data have been collected.',
];

export const AADHAAR_URL_TTL_SECONDS = 60;

export const BENEFICIARY_PAGE_SIZE = 20;

export const LOTTERY_RESULTS_PAGE_SIZE = 25;

export const COLLECTION_STATUS = {
  pending: { label: 'Pending', tone: 'amber' },
  collected: { label: 'Collected', tone: 'green' },
  not_collected: { label: 'Not collected', tone: 'red' },
  cancelled: { label: 'Cancelled', tone: 'slate' },
};

// Mirrors public.lottery_policy() (migration 007) for display only. The
// database is the authority; the lottery page shows the server's values.
export const LOTTERY_POLICY_TEXT = {
  1: 'Women with a disability',
  2: 'Women aged 51 or older (completed years) on the lottery date',
  3: 'Women who are widowed, divorced, separated or never married',
};

export const PRIORITY_CATEGORY = {
  1: 'Priority 1 · Disability',
  2: 'Priority 2 · Above 50',
  3: 'Priority 3 · Without husband',
};
