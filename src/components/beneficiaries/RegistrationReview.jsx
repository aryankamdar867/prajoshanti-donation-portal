import { Link } from 'react-router-dom';
import { AlertTriangle, Info, Loader2, Pencil, ShieldAlert, ShieldCheck } from 'lucide-react';
import { CONSENT_STATEMENTS, GENDER_LABELS, HUSBAND_STATUS_LABELS } from '../../utils/constants';
import { maskAadhaar } from '../../utils/aadhaar';
import { ageFromDob, HUSBAND_NAME_NOT_APPLICABLE } from '../../utils/beneficiary';
import { formatDate } from '../../utils/formatters';

function Row({ label, children }) {
  return (
    <div className="grid grid-cols-3 gap-3 py-2">
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd className="col-span-2 break-words text-sm font-medium text-slate-900">{children || '—'}</dd>
    </div>
  );
}

function Section({ title, onEdit, children }) {
  return (
    <section className="rounded-lg border border-slate-200">
      <header className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <button type="button" onClick={onEdit} className="btn-ghost px-2 py-1 text-xs">
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          Edit
        </button>
      </header>
      <dl className="divide-y divide-slate-100 px-4">{children}</dl>
    </section>
  );
}

/**
 * Section D: everything that will be saved, the document preview, duplicate
 * checks and the consent confirmation.
 */
export default function RegistrationReview({
  values,
  imageUrl,
  onEditStep,
  duplicate,
  consent,
  onConsentChange,
  acknowledgePossibleDuplicate,
  onAcknowledgeChange,
  ocrStatus,
}) {
  const age = ageFromDob(values.date_of_birth);
  const husbandApplicable = !HUSBAND_NAME_NOT_APPLICABLE.has(values.husband_status);

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-3">
          <Section title="Personal details" onEdit={() => onEditStep(1)}>
            <Row label="Full name">{values.full_name}</Row>
            <Row label="Date of birth">
              {formatDate(values.date_of_birth)}
              {age !== null && <span className="font-normal text-slate-500"> · {age} years</span>}
            </Row>
            <Row label="Gender">{GENDER_LABELS[values.gender]}</Row>
            <Row label="Aadhaar">
              <span className="font-mono">{maskAadhaar(values.aadhaar_number)}</span>
              <span className="block text-xs font-normal text-slate-500">Only the masked number is stored</span>
            </Row>
            <Row label="Address">
              <span className="whitespace-pre-line">{values.address}</span>
            </Row>
            <Row label="Source">{ocrStatus === 'done' ? 'OCR, checked by administrator' : 'Manual entry'}</Row>
          </Section>

          <Section title="Household & other details" onEdit={() => onEditStep(2)}>
            <Row label="Mobile">{values.mobile_number && `+91 ${values.mobile_number}`}</Row>
            <Row label="Household size">{values.household_members_count && `${values.household_members_count} people`}</Row>
            <Row label="Disability">
              {values.has_disability === 'yes' ? 'Yes' : 'No'}
              {values.has_disability === 'yes' && values.disability_details && (
                <span className="block font-normal text-slate-600">{values.disability_details}</span>
              )}
            </Row>
            <Row label="Husband status">{HUSBAND_STATUS_LABELS[values.husband_status]}</Row>
            {husbandApplicable && <Row label="Husband's name">{values.husband_name}</Row>}
            <Row label="Remarks">
              <span className="whitespace-pre-line font-normal">{values.remarks}</span>
            </Row>
          </Section>
        </div>

        <div className="space-y-4 lg:col-span-2">
          <section className="rounded-lg border border-slate-200">
            <header className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
              <h3 className="text-sm font-semibold text-slate-900">Aadhaar document</h3>
              <button type="button" onClick={() => onEditStep(0)} className="btn-ghost px-2 py-1 text-xs">
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                Change
              </button>
            </header>
            <div className="p-3">
              {imageUrl ? (
                <img src={imageUrl} alt="Aadhaar card to be stored" className="mx-auto max-h-64 rounded-md object-contain" draggable={false} />
              ) : (
                <p className="text-sm text-red-600">No document captured.</p>
              )}
            </div>
          </section>

          <DuplicateStatus duplicate={duplicate} acknowledged={acknowledgePossibleDuplicate} onAcknowledgeChange={onAcknowledgeChange} />
        </div>
      </div>

      <fieldset className="rounded-lg border border-brand-200 bg-brand-50/50 p-4 sm:p-5">
        <legend className="px-1 text-sm font-semibold text-brand-900">Consent and authorisation</legend>
        <p className="mb-3 text-sm text-slate-600">Confirm each statement before registering.</p>
        <div className="space-y-3">
          {CONSENT_STATEMENTS.map((statement, index) => (
            <label key={statement} className="flex cursor-pointer items-start gap-3 text-sm text-slate-800">
              <input
                type="checkbox"
                checked={Boolean(consent[index])}
                onChange={(event) => onConsentChange(index, event.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-brand-700 focus:ring-brand-600"
              />
              <span>{statement}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

function DuplicateStatus({ duplicate, acknowledged, onAcknowledgeChange }) {
  if (duplicate.loading) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-slate-200 p-4 text-sm text-slate-600">
        <Loader2 className="h-4 w-4 animate-spin text-brand-700" aria-hidden="true" />
        Checking for existing registrations…
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {duplicate.error && (
        <div role="alert" className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Duplicate check could not run: {duplicate.error}</span>
        </div>
      )}

      {duplicate.aadhaar?.duplicate ? (
        <div role="alert" className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            This Aadhaar card is already registered as{' '}
            {duplicate.aadhaar.beneficiary_id ? (
              <Link to={`/beneficiaries/${duplicate.aadhaar.beneficiary_id}`} className="font-semibold underline">
                {duplicate.aadhaar.beneficiary_code}
              </Link>
            ) : (
              <strong>{duplicate.aadhaar.beneficiary_code}</strong>
            )}
            . A second registration is not allowed.
          </span>
        </div>
      ) : duplicate.aadhaar?.enabled ? (
        <div className="flex gap-2 rounded-lg border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>No existing registration with this Aadhaar number.</span>
        </div>
      ) : duplicate.aadhaar && !duplicate.aadhaar.enabled ? (
        <div className="flex gap-2 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>The Aadhaar duplicate check is not enabled on the server, so only name and date of birth were compared.</span>
        </div>
      ) : null}

      {duplicate.possible?.length > 0 && !duplicate.aadhaar?.duplicate && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="flex gap-2 font-medium">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            Someone with the same name and date of birth is already registered:
          </p>
          <ul className="mt-2 space-y-1 pl-6">
            {duplicate.possible.map((row) => (
              <li key={row.id}>
                <Link to={`/beneficiaries/${row.id}`} target="_blank" rel="noreferrer" className="font-mono font-semibold underline">
                  {row.beneficiary_code}
                </Link>{' '}
                · {row.full_name}
              </li>
            ))}
          </ul>
          <label className="mt-3 flex cursor-pointer items-start gap-2 pl-6">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(event) => onAcknowledgeChange(event.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-amber-400 text-brand-700 focus:ring-brand-600"
            />
            <span>I have checked, and this is a different woman.</span>
          </label>
        </div>
      )}
    </div>
  );
}
