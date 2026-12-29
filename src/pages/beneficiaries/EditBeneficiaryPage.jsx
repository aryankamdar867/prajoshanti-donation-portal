import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Loader2, Save } from 'lucide-react';
import toast from 'react-hot-toast';
import PageHeader from '../../components/common/PageHeader';
import Card from '../../components/common/Card';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import ErrorState from '../../components/common/ErrorState';
import EmptyState from '../../components/common/EmptyState';
import Spinner from '../../components/common/Spinner';
import FormField, { inputClass } from '../../components/common/FormField';
import PersonalDetailsFields from '../../components/beneficiaries/PersonalDetailsFields';
import HouseholdDetailsFields from '../../components/beneficiaries/HouseholdDetailsFields';
import { getBeneficiary, updateBeneficiary } from '../../services/beneficiaryService';
import {
  changedFields,
  personalWarnings,
  rowToFormValues,
  toEditablePatch,
  validateHousehold,
  validatePersonal,
} from '../../utils/beneficiary';
import { REGISTRATION_STATUS } from '../../utils/constants';

const FIELD_LABELS = {
  full_name: 'Full name',
  date_of_birth: 'Date of birth',
  gender: 'Gender',
  address: 'Address',
  mobile_number: 'Mobile number',
  has_disability: 'Disability status',
  disability_details: 'Disability details',
  household_members_count: 'Household size',
  husband_status: 'Husband status',
  husband_name: "Husband's name",
  remarks: 'Remarks',
  registration_status: 'Registration status',
};

function patchFrom(values, status) {
  return { ...toEditablePatch(values), registration_status: status };
}

export default function EditBeneficiaryPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [row, setRow] = useState(null);
  const [loadState, setLoadState] = useState({ loading: true, error: null });
  const [values, setValues] = useState(null);
  const [status, setStatus] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoadState({ loading: true, error: null });
    try {
      const data = await getBeneficiary(id);
      setRow(data);
      if (data) {
        setValues(rowToFormValues(data));
        setStatus(data.registration_status);
      }
      setLoadState({ loading: false, error: null });
    } catch (error) {
      setLoadState({ loading: false, error: error.message });
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const errors = useMemo(
    () => (values ? { ...validatePersonal(values, { requireAadhaar: false }), ...validateHousehold(values) } : {}),
    [values],
  );
  const warnings = useMemo(() => (values ? personalWarnings(values) : {}), [values]);

  const changes = useMemo(() => {
    if (!row || !values || Object.keys(errors).length) return [];
    return changedFields(patchFrom(rowToFormValues(row), row.registration_status), patchFrom(values, status));
  }, [row, values, status, errors]);

  const dirty = useMemo(() => {
    if (!row || !values) return false;
    return JSON.stringify(rowToFormValues(row)) !== JSON.stringify(values) || status !== row.registration_status;
  }, [row, values, status]);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const handleChange = useCallback((key, value) => setValues((current) => ({ ...current, [key]: value })), []);

  const requestSave = (event) => {
    event.preventDefault();
    if (Object.keys(errors).length) {
      setAttempted(true);
      document.getElementById(Object.keys(errors)[0])?.focus();
      toast.error('Please correct the highlighted fields.');
      return;
    }
    if (!changes.length) {
      toast('No changes to save.');
      return;
    }
    setConfirmOpen(true);
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const after = patchFrom(values, status);
      const patch = Object.fromEntries(changes.map((key) => [key, after[key]]));
      await updateBeneficiary(id, patch);
      toast.success('Changes saved and recorded in the audit log.');
      setConfirmOpen(false);
      navigate(`/beneficiaries/${id}`);
    } catch (error) {
      toast.error(error.message || 'Could not save changes.');
    } finally {
      setSaving(false);
    }
  };

  if (loadState.loading) {
    return (
      <div className="flex justify-center py-24">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }
  if (loadState.error) {
    return (
      <div className="card">
        <ErrorState title="Could not load this beneficiary" message={loadState.error} onRetry={load} />
      </div>
    );
  }
  if (!row || !values) {
    return (
      <div className="card">
        <EmptyState title="Beneficiary not found" action={<Link to="/beneficiaries" className="btn-secondary">Back to all beneficiaries</Link>} />
      </div>
    );
  }

  const shownErrors = attempted ? errors : {};
  const archiving = status === 'archived' && row.registration_status !== 'archived';

  return (
    <form onSubmit={requestSave} className="space-y-6" noValidate>
      <div>
        <Link to={`/beneficiaries/${id}`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to profile
        </Link>
      </div>

      <PageHeader
        title={`Edit ${row.full_name}`}
        description={<span className="font-mono">{row.beneficiary_code}</span>}
      />

      <Card title="Personal details" description="The Aadhaar number and document cannot be changed here.">
        <PersonalDetailsFields values={values} errors={shownErrors} warnings={warnings} onChange={handleChange} disabled={saving} />
      </Card>

      <Card title="Household & other details">
        <HouseholdDetailsFields values={values} errors={shownErrors} onChange={handleChange} disabled={saving} />
      </Card>

      <Card title="Registration status">
        <div className="max-w-sm">
          <FormField
            id="registration_status"
            label="Status"
            hint="Records are never deleted. Use Archived to retire a record."
            warning={archiving ? 'Archived beneficiaries are excluded from totals and the lottery.' : undefined}
          >
            <select
              id="registration_status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className={inputClass({ warning: archiving })}
              aria-describedby="registration_status-help"
              disabled={saving}
            >
              {Object.entries(REGISTRATION_STATUS).map(([value, meta]) => (
                <option key={value} value={value}>
                  {meta.label}
                </option>
              ))}
            </select>
          </FormField>
        </div>
      </Card>

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-col-reverse gap-2 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:mx-0 sm:flex-row sm:justify-end sm:rounded-xl sm:border">
        <Link to={`/beneficiaries/${id}`} className="btn-secondary">
          Cancel
        </Link>
        <button type="submit" className="btn-primary" disabled={saving || !dirty}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}
          Save changes
        </button>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Save these changes?"
        confirmLabel={saving ? 'Saving…' : 'Save changes'}
        onConfirm={save}
        onCancel={() => !saving && setConfirmOpen(false)}
        busy={saving}
        tone={archiving ? 'danger' : 'primary'}
      >
        <p>The following will be updated, and the change will be recorded in the audit log:</p>
        <ul className="mt-2 list-disc space-y-0.5 pl-5">
          {changes.map((key) => (
            <li key={key}>{FIELD_LABELS[key] ?? key}</li>
          ))}
        </ul>
      </ConfirmDialog>
    </form>
  );
}
