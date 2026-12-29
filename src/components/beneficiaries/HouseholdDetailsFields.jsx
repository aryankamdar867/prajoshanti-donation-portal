import FormField, { inputClass } from '../common/FormField';
import { HUSBAND_STATUS_LABELS, HUSBAND_STATUS_OPTIONS } from '../../utils/constants';
import { HUSBAND_NAME_NOT_APPLICABLE } from '../../utils/beneficiary';

function RadioPill({ name, value, checked, onChange, children, disabled }) {
  return (
    <label
      className={`flex cursor-pointer items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium transition ${
        checked ? 'border-brand-600 bg-brand-50 text-brand-800 ring-1 ring-brand-600' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
      } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
    >
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} className="sr-only" disabled={disabled} />
      <span className={`h-3.5 w-3.5 rounded-full border ${checked ? 'border-4 border-brand-700' : 'border-slate-400'}`} aria-hidden="true" />
      {children}
    </label>
  );
}

/** Section C: details entered manually by the administrator. */
export default function HouseholdDetailsFields({ values, errors = {}, onChange, disabled = false }) {
  const set = (key) => (event) => onChange(key, event.target.value);
  const husbandNameApplicable = values.husband_status && !HUSBAND_NAME_NOT_APPLICABLE.has(values.husband_status);
  const describe = (key) => (errors[key] ? `${key}-help` : undefined);

  // Keep a legacy value (e.g. 'deserted') selectable when editing old records.
  const statusOptions = HUSBAND_STATUS_OPTIONS.some((o) => o.value === values.husband_status) || !values.husband_status
    ? HUSBAND_STATUS_OPTIONS
    : [...HUSBAND_STATUS_OPTIONS, { value: values.husband_status, label: HUSBAND_STATUS_LABELS[values.husband_status] ?? values.husband_status }];

  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <FormField id="mobile_number" label="Mobile number" required error={errors.mobile_number} hint="10 digits, without +91">
        <div className="flex">
          <span className="inline-flex items-center rounded-l-lg border border-r-0 border-slate-300 bg-slate-50 px-3 text-sm text-slate-500">
            +91
          </span>
          <input
            id="mobile_number"
            type="tel"
            inputMode="numeric"
            autoComplete="off"
            value={values.mobile_number}
            onChange={(event) => onChange('mobile_number', event.target.value.replace(/\D/g, '').slice(0, 10))}
            className={inputClass({ error: errors.mobile_number, extra: 'rounded-l-none' })}
            aria-invalid={Boolean(errors.mobile_number)}
            aria-describedby={describe('mobile_number') ?? 'mobile_number-help'}
            disabled={disabled}
          />
        </div>
      </FormField>

      <FormField
        id="household_members_count"
        label="Number of people in the household"
        required
        error={errors.household_members_count}
        hint="Including the beneficiary"
      >
        <input
          id="household_members_count"
          type="number"
          inputMode="numeric"
          min={1}
          max={50}
          step={1}
          value={values.household_members_count}
          onChange={set('household_members_count')}
          className={inputClass({ error: errors.household_members_count })}
          aria-invalid={Boolean(errors.household_members_count)}
          aria-describedby={describe('household_members_count') ?? 'household_members_count-help'}
          disabled={disabled}
        />
      </FormField>

      <fieldset className="sm:col-span-2">
        <legend className="label">
          Disability status<span className="ml-0.5 text-red-600" aria-hidden="true">*</span>
        </legend>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-describedby={describe('has_disability')}>
          <RadioPill name="has_disability" value="yes" checked={values.has_disability === 'yes'} onChange={set('has_disability')} disabled={disabled}>
            Yes
          </RadioPill>
          <RadioPill name="has_disability" value="no" checked={values.has_disability === 'no'} onChange={set('has_disability')} disabled={disabled}>
            No
          </RadioPill>
        </div>
        {errors.has_disability && (
          <p id="has_disability-help" className="mt-1.5 text-xs text-red-600">
            {errors.has_disability}
          </p>
        )}
      </fieldset>

      {values.has_disability === 'yes' && (
        <FormField
          id="disability_details"
          label="Type / details of disability"
          required
          error={errors.disability_details}
          hint="E.g. locomotor, visual, hearing, intellectual; percentage if a certificate is available"
          className="sm:col-span-2"
        >
          <textarea
            id="disability_details"
            rows={2}
            value={values.disability_details}
            onChange={set('disability_details')}
            className={inputClass({ error: errors.disability_details })}
            aria-invalid={Boolean(errors.disability_details)}
            aria-describedby="disability_details-help"
            disabled={disabled}
            maxLength={500}
          />
        </FormField>
      )}

      <FormField id="husband_status" label="Husband status" required error={errors.husband_status} hint="Record the actual status — do not assume.">
        <select
          id="husband_status"
          value={values.husband_status}
          onChange={set('husband_status')}
          className={inputClass({ error: errors.husband_status })}
          aria-invalid={Boolean(errors.husband_status)}
          aria-describedby="husband_status-help"
          disabled={disabled}
        >
          <option value="">Select…</option>
          {statusOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </FormField>

      <FormField
        id="husband_name"
        label="Husband's name"
        error={errors.husband_name}
        hint={husbandNameApplicable ? 'Optional' : 'Not applicable for unmarried women'}
      >
        <input
          id="husband_name"
          type="text"
          autoComplete="off"
          value={husbandNameApplicable ? values.husband_name : ''}
          onChange={set('husband_name')}
          className={inputClass({ error: errors.husband_name })}
          aria-invalid={Boolean(errors.husband_name)}
          aria-describedby="husband_name-help"
          disabled={disabled || !husbandNameApplicable}
          maxLength={150}
        />
      </FormField>

      <FormField id="remarks" label="Additional remarks" error={errors.remarks} hint="Optional · do not enter Aadhaar or bank numbers here" className="sm:col-span-2">
        <textarea
          id="remarks"
          rows={3}
          value={values.remarks}
          onChange={set('remarks')}
          className={inputClass({ error: errors.remarks })}
          aria-invalid={Boolean(errors.remarks)}
          aria-describedby="remarks-help"
          disabled={disabled}
          maxLength={1000}
        />
      </FormField>
    </div>
  );
}
