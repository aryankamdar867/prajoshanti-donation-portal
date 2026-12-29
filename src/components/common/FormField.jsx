import { AlertCircle, AlertTriangle } from 'lucide-react';

/** Tailwind classes for an input in its current validation state. */
export function inputClass({ error, warning, extra = '' } = {}) {
  const state = error
    ? 'border-red-400 focus:border-red-500 focus:ring-red-500/20'
    : warning
      ? 'border-amber-400 bg-amber-50/40 focus:border-amber-500 focus:ring-amber-500/20'
      : '';
  return `input ${state} ${extra}`.trim();
}

/**
 * Label + control + hint/warning/error. The control must set
 * aria-describedby={`${id}-help`} and aria-invalid itself.
 */
export default function FormField({ id, label, required = false, error, warning, hint, children, className = '' }) {
  const message = error || warning || hint;
  return (
    <div className={className}>
      {label && (
        <label htmlFor={id} className="label">
          {label}
          {required && (
            <span className="ml-0.5 text-red-600" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}
      {children}
      {message && (
        <p
          id={`${id}-help`}
          className={`mt-1.5 flex items-start gap-1.5 text-xs ${
            error ? 'text-red-600' : warning ? 'text-amber-700' : 'text-slate-500'
          }`}
        >
          {error && <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
          {!error && warning && <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
          <span>{message}</span>
        </p>
      )}
    </div>
  );
}
