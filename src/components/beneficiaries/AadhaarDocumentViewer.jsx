import { useEffect, useState } from 'react';
import { EyeOff, FileLock2, Loader2, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { getAadhaarDocumentUrl } from '../../services/beneficiaryService';
import { AADHAAR_URL_TTL_SECONDS } from '../../utils/constants';

/**
 * Shows the stored Aadhaar image only on request, through a signed URL that
 * expires after AADHAAR_URL_TTL_SECONDS. Each view is written to the audit log.
 */
export default function AadhaarDocumentViewer({ path, beneficiaryId }) {
  const { user } = useAuth();
  const [state, setState] = useState({ status: 'hidden', url: null, expiresAt: 0, error: '' });
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (state.status !== 'visible') return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [state.status]);

  if (!path) {
    return <p className="text-sm text-slate-500">No Aadhaar document is stored for this beneficiary.</p>;
  }

  const show = async () => {
    setState({ status: 'loading', url: null, expiresAt: 0, error: '' });
    try {
      const { url, expiresAt } = await getAadhaarDocumentUrl({ path, beneficiaryId, adminId: user?.id });
      setNow(Date.now());
      setState({ status: 'visible', url, expiresAt, error: '' });
    } catch (error) {
      setState({ status: 'error', url: null, expiresAt: 0, error: error.message });
    }
  };

  const hide = () => setState({ status: 'hidden', url: null, expiresAt: 0, error: '' });
  const secondsLeft = Math.max(0, Math.ceil((state.expiresAt - now) / 1000));

  if (state.status === 'visible') {
    return (
      <div className="space-y-3">
        <img
          src={state.url}
          alt="Aadhaar card"
          referrerPolicy="no-referrer"
          draggable={false}
          className="mx-auto max-h-80 w-auto rounded-lg border border-slate-200 object-contain"
          onError={() => setState((s) => ({ ...s, status: 'error', url: null, error: 'The secure link has expired. Open it again.' }))}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-brand-700" aria-hidden="true" />
            {secondsLeft > 0
              ? `Secure link expires in ${secondsLeft}s`
              : 'Secure link expired. The image stays on this screen until you hide it.'}
          </span>
          <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={hide}>
            <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
            Hide document
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
      <FileLock2 className="h-8 w-8 text-slate-400" aria-hidden="true" />
      <p className="max-w-xs text-sm text-slate-600">
        The document is stored privately. Opening it creates a link that expires after {AADHAAR_URL_TTL_SECONDS} seconds, and
        the access is recorded in the audit log.
      </p>
      {state.status === 'error' && (
        <p role="alert" className="text-sm text-red-600">
          {state.error}
        </p>
      )}
      <button type="button" className="btn-secondary" onClick={show} disabled={state.status === 'loading'}>
        {state.status === 'loading' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        View Aadhaar document
      </button>
    </div>
  );
}
