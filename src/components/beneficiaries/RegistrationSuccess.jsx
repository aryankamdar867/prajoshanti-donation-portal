import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Copy, Check, UserPlus, UserRound } from 'lucide-react';

export default function RegistrationSuccess({ result, onRegisterAnother }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(result.beneficiary_code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard unavailable (e.g. insecure context) — the ID is visible anyway
    }
  };

  return (
    <div className="card mx-auto max-w-xl p-6 text-center sm:p-10">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-700">
        <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
      </div>
      <h2 className="mt-4 text-lg font-semibold text-slate-900">Beneficiary registered</h2>
      <p className="mt-1 text-sm text-slate-500">
        {result.full_name} has been registered{result.replayed ? ' (this submission had already been saved)' : ''}.
      </p>

      <div className="mt-6 rounded-xl border border-brand-200 bg-brand-50/60 p-5">
        <p className="text-xs font-medium uppercase tracking-wide text-brand-800">Beneficiary ID</p>
        <div className="mt-1 flex items-center justify-center gap-2">
          <p className="font-mono text-2xl font-semibold tracking-wide text-brand-900 sm:text-3xl" data-testid="beneficiary-code">
            {result.beneficiary_code}
          </p>
          <button type="button" onClick={copy} className="rounded-md p-2 text-brand-700 hover:bg-brand-100" aria-label="Copy beneficiary ID">
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          </button>
        </div>
        <p className="mt-1 text-xs text-brand-800/80">Write this ID on the beneficiary's ration card or slip.</p>
      </div>

      {result.duplicate_check === 'not_configured' && (
        <p className="mt-4 text-xs text-slate-500">Aadhaar duplicate detection is not enabled on the server.</p>
      )}

      <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
        <Link to={`/beneficiaries/${result.id}`} className="btn-secondary">
          <UserRound className="h-4 w-4" aria-hidden="true" />
          View profile
        </Link>
        <button type="button" onClick={onRegisterAnother} className="btn-primary">
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          Register another woman
        </button>
      </div>
    </div>
  );
}
