import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import FormField, { inputClass } from '../common/FormField';
import { GENDER_OPTIONS } from '../../utils/constants';
import { formatAadhaarInput, maskAadhaar } from '../../utils/aadhaar';
import { ageFromDob, todayIst } from '../../utils/beneficiary';

const LOW_CONFIDENCE_MESSAGE = 'Low OCR confidence — check this against the card.';

/**
 * Section B fields: name, date of birth, gender, address and (registration
 * only) the Aadhaar number, which is used transiently and never stored.
 */
export default function PersonalDetailsFields({
  values,
  errors = {},
  warnings = {},
  lowConfidence = [],
  onChange,
  showAadhaar = false,
  disabled = false,
}) {
  const [revealAadhaar, setRevealAadhaar] = useState(false);
  const low = new Set(lowConfidence);
  const age = ageFromDob(values.date_of_birth);

  const warn = (key) => warnings[key] || (low.has(key) ? LOW_CONFIDENCE_MESSAGE : undefined);
  const describe = (key) => (errors[key] || warn(key) ? `${key}-help` : undefined);
  const set = (key) => (event) => onChange(key, event.target.value);

  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <FormField id="full_name" label="Full name (as on Aadhaar)" required error={errors.full_name} warning={warn('full_name')} className="sm:col-span-2">
        <input
          id="full_name"
          type="text"
          autoComplete="off"
          value={values.full_name}
          onChange={set('full_name')}
          className={inputClass({ error: errors.full_name, warning: warn('full_name') })}
          aria-invalid={Boolean(errors.full_name)}
          aria-describedby={describe('full_name')}
          disabled={disabled}
          maxLength={150}
        />
      </FormField>

      <FormField
        id="date_of_birth"
        label="Date of birth"
        required
        error={errors.date_of_birth}
        warning={warn('date_of_birth')}
        hint={age !== null ? `Age: ${age} years` : undefined}
      >
        <input
          id="date_of_birth"
          type="date"
          value={values.date_of_birth}
          onChange={set('date_of_birth')}
          max={todayIst()}
          min="1900-01-02"
          className={inputClass({ error: errors.date_of_birth, warning: warn('date_of_birth') })}
          aria-invalid={Boolean(errors.date_of_birth)}
          aria-describedby={describe('date_of_birth')}
          disabled={disabled}
        />
      </FormField>

      <FormField id="gender" label="Gender" required error={errors.gender} warning={warn('gender')}>
        <select
          id="gender"
          value={values.gender}
          onChange={set('gender')}
          className={inputClass({ error: errors.gender, warning: warn('gender') })}
          aria-invalid={Boolean(errors.gender)}
          aria-describedby={describe('gender')}
          disabled={disabled}
        >
          {GENDER_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </FormField>

      {showAadhaar && (
        <FormField
          id="aadhaar_number"
          label="Aadhaar number"
          required
          error={errors.aadhaar_number}
          warning={warn('aadhaar_number')}
          hint={
            values.aadhaar_number
              ? `Only ${maskAadhaar(values.aadhaar_number) || 'the last 4 digits'} will be stored.`
              : 'Used only to store the last 4 digits and check for duplicates. The full number is never saved.'
          }
          className="sm:col-span-2"
        >
          <div className="relative">
            <input
              id="aadhaar_number"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              data-lpignore="true"
              data-1p-ignore="true"
              placeholder="1234 5678 9012"
              value={values.aadhaar_number}
              onChange={(event) => onChange('aadhaar_number', formatAadhaarInput(event.target.value))}
              style={revealAadhaar ? undefined : { WebkitTextSecurity: 'disc' }}
              className={inputClass({ error: errors.aadhaar_number, warning: warn('aadhaar_number'), extra: 'pr-11 font-mono tracking-wider' })}
              aria-invalid={Boolean(errors.aadhaar_number)}
              aria-describedby={describe('aadhaar_number') ?? 'aadhaar_number-help'}
              disabled={disabled}
            />
            <button
              type="button"
              onClick={() => setRevealAadhaar((v) => !v)}
              className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600"
              aria-label={revealAadhaar ? 'Hide Aadhaar number' : 'Show Aadhaar number'}
              aria-pressed={revealAadhaar}
            >
              {revealAadhaar ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </FormField>
      )}

      <FormField id="address" label="Address" required error={errors.address} warning={warn('address')} className="sm:col-span-2">
        <textarea
          id="address"
          rows={3}
          value={values.address}
          onChange={set('address')}
          className={inputClass({ error: errors.address, warning: warn('address') })}
          aria-invalid={Boolean(errors.address)}
          aria-describedby={describe('address')}
          disabled={disabled}
          maxLength={500}
        />
      </FormField>
    </div>
  );
}
