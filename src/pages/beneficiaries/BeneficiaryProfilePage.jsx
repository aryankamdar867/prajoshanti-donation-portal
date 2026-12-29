import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ClipboardList, History, Pencil } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import Card from '../../components/common/Card';
import ErrorState from '../../components/common/ErrorState';
import EmptyState from '../../components/common/EmptyState';
import Spinner from '../../components/common/Spinner';
import StatusBadge from '../../components/common/StatusBadge';
import AadhaarDocumentViewer from '../../components/beneficiaries/AadhaarDocumentViewer';
import BeneficiaryLotteryHistory from '../../components/lottery/BeneficiaryLotteryHistory';
import {
  getBeneficiary,
  getBeneficiaryActivity,
  getBeneficiaryEligibility,
} from '../../services/beneficiaryService';
import { ageFromDob } from '../../utils/beneficiary';
import { formatDate } from '../../utils/formatters';
import {
  GENDER_LABELS,
  HUSBAND_STATUS_LABELS,
  PRIORITY_CATEGORY,
  REGISTRATION_STATUS,
} from '../../utils/constants';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ACTION_LABELS = {
  insert: 'Record created',
  update: 'Details updated',
  register_beneficiary: 'Registered',
  view_aadhaar_document: 'Aadhaar document viewed',
};

const COLUMN_LABELS = {
  full_name: 'name',
  date_of_birth: 'date of birth',
  gender: 'gender',
  address: 'address',
  mobile_number: 'mobile number',
  has_disability: 'disability status',
  disability_details: 'disability details',
  household_members_count: 'household size',
  husband_status: 'husband status',
  husband_name: "husband's name",
  remarks: 'remarks',
  registration_status: 'registration status',
};

function Detail({ label, children, className = '' }) {
  return (
    <div className={className}>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 break-words text-sm text-slate-900">{children ?? '—'}</dd>
    </div>
  );
}

function FuturePanel({ icon, title, description }) {
  return (
    <Card title={title} bodyClassName="">
      <EmptyState compact icon={icon} title="Not available yet" description={description} />
    </Card>
  );
}

export default function BeneficiaryProfilePage() {
  const { id } = useParams();
  const [state, setState] = useState({ loading: true, error: null, row: null, eligibility: null, activity: [] });

  const load = useCallback(async () => {
    if (!UUID.test(id)) {
      setState({ loading: false, error: null, row: null, eligibility: null, activity: [] });
      return;
    }
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const [row, eligibility, activity] = await Promise.all([
        getBeneficiary(id),
        getBeneficiaryEligibility(id).catch(() => null),
        getBeneficiaryActivity(id).catch(() => []),
      ]);
      setState({ loading: false, error: null, row, eligibility, activity });
    } catch (error) {
      setState({ loading: false, error: error.message, row: null, eligibility: null, activity: [] });
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const { loading, error, row, eligibility, activity } = state;

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="card">
        <ErrorState title="Could not load this beneficiary" message={error} onRetry={load} />
      </div>
    );
  }
  if (!row) {
    return (
      <div className="card">
        <EmptyState
          title="Beneficiary not found"
          description="The record does not exist or you do not have access to it."
          action={<Link to="/beneficiaries" className="btn-secondary">Back to all beneficiaries</Link>}
        />
      </div>
    );
  }

  const status = REGISTRATION_STATUS[row.registration_status] ?? { label: row.registration_status, tone: 'slate' };
  const age = eligibility?.age_years ?? ageFromDob(row.date_of_birth);

  return (
    <div className="space-y-6">
      <div>
        <Link to="/beneficiaries" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All beneficiaries
        </Link>
      </div>

      <PageHeader
        title={row.full_name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{row.beneficiary_code}</span>
            <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
          </span>
        }
        actions={
          <Link to={`/beneficiaries/${row.id}/edit`} className="btn-primary">
            <Pencil className="h-4 w-4" aria-hidden="true" />
            Edit details
          </Link>
        }
      />

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card title="Personal information">
            <dl className="grid gap-5 sm:grid-cols-2">
              <Detail label="Full name">{row.full_name}</Detail>
              <Detail label="Date of birth">
                {formatDate(row.date_of_birth)}
                {age !== null && <span className="text-slate-500"> · {age} years</span>}
              </Detail>
              <Detail label="Gender">{GENDER_LABELS[row.gender] ?? row.gender}</Detail>
              <Detail label="Mobile number">{row.mobile_number ? `+91 ${row.mobile_number}` : null}</Detail>
              <Detail label="Aadhaar (masked)">
                <span className="font-mono">{row.masked_aadhaar_number}</span>
              </Detail>
              <Detail label="Address" className="sm:col-span-2">
                <span className="whitespace-pre-line">{row.address}</span>
              </Detail>
            </dl>
          </Card>

          <div className="grid gap-6 md:grid-cols-2">
            <Card title="Household information">
              <dl className="grid gap-5">
                <Detail label="People in household">{row.household_members_count}</Detail>
                <Detail label="Husband status">{HUSBAND_STATUS_LABELS[row.husband_status] ?? row.husband_status}</Detail>
                {row.husband_status !== 'never_married' && <Detail label="Husband's name">{row.husband_name}</Detail>}
              </dl>
            </Card>
            <Card title="Disability information">
              <dl className="grid gap-5">
                <Detail label="Disability">
                  {row.has_disability ? <StatusBadge tone="blue">Yes</StatusBadge> : 'No'}
                </Detail>
                {row.has_disability && <Detail label="Type / details">{row.disability_details}</Detail>}
              </dl>
            </Card>
          </div>

          <Card title="Registration">
            <dl className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <Detail label="Beneficiary ID">
                <span className="font-mono">{row.beneficiary_code}</span>
              </Detail>
              <Detail label="Registration date">{formatDate(row.registration_date)}</Detail>
              <Detail label="Status">
                <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
              </Detail>
              <Detail label="Consent recorded">
                {row.consent_recorded_at ? formatDate(row.consent_recorded_at) : 'Not recorded'}
                {row.consent_version && <span className="block text-xs text-slate-500">Wording {row.consent_version}</span>}
              </Detail>
              <Detail label="Details source">{row.ocr_assisted ? 'OCR, checked by administrator' : 'Manual entry'}</Detail>
              <Detail label="Last updated">{formatDate(row.updated_at)}</Detail>
              {row.remarks && (
                <Detail label="Remarks" className="sm:col-span-2 lg:col-span-3">
                  <span className="whitespace-pre-line">{row.remarks}</span>
                </Detail>
              )}
            </dl>
          </Card>

          <div className="grid gap-6 md:grid-cols-2">
            <BeneficiaryLotteryHistory beneficiaryId={row.id} />
            <FuturePanel icon={ClipboardList} title="Ration collection history" description="Ration collections will be listed here once the distribution module is built." />
          </div>
        </div>

        <div className="space-y-6">
          <Card title="Aadhaar document" description="Authorised access only">
            <AadhaarDocumentViewer path={row.aadhaar_image_path} beneficiaryId={row.id} />
            {row.aadhaar_image_path && (
              <p className={`mt-3 text-xs ${row.aadhaar_image_masking ? 'text-slate-500' : 'font-medium text-red-700'}`}>
                {row.aadhaar_image_masking === 'auto' && 'First 8 digits masked automatically before upload.'}
                {row.aadhaar_image_masking === 'manual' && 'First 8 digits masked manually by the administrator before upload.'}
                {!row.aadhaar_image_masking && 'No masking record — this image was uploaded before masking was introduced and may show the full Aadhaar number.'}
              </p>
            )}
          </Card>

          <Card title="Lottery preparation" description="Derived by the database; the lottery itself is not run yet">
            <dl className="grid gap-4">
              <Detail label="Age (today)">{age !== null ? `${age} years` : null}</Detail>
              <Detail label="Priority category">
                {eligibility?.priority_category ? PRIORITY_CATEGORY[eligibility.priority_category] : 'Not in a priority category'}
              </Detail>
              <Detail label="Eligible for the lottery">
                {eligibility ? (eligibility.is_eligible ? 'Yes' : 'No — must be active and in a priority category') : null}
              </Detail>
            </dl>
          </Card>

          <Card title="Activity" description="From the audit log" bodyClassName="">
            {activity.length === 0 ? (
              <EmptyState compact icon={History} title="No activity recorded" />
            ) : (
              <ol className="divide-y divide-slate-100">
                {activity.map((entry) => (
                  <li key={entry.id} className="px-5 py-3">
                    <p className="text-sm font-medium text-slate-800">{ACTION_LABELS[entry.action] ?? entry.action}</p>
                    {Array.isArray(entry.details?.changed_columns) && (
                      <p className="text-xs text-slate-500">
                        Changed: {entry.details.changed_columns.map((c) => COLUMN_LABELS[c] ?? c.replace(/_/g, ' ')).join(', ')}
                      </p>
                    )}
                    <p className="text-xs text-slate-400">
                      {new Date(entry.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
