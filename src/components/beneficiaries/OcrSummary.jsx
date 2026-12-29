import { AlertTriangle, Info, PenLine, RefreshCcw, ScanText } from 'lucide-react';
import { LOW_CONFIDENCE_THRESHOLD } from '../../services/ocr/aadhaarParser';

/** Banner above Section B explaining where the values came from. */
export default function OcrSummary({ ocr, onRerun, rerunDisabled }) {
  if (ocr.status === 'skipped') {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
        <PenLine className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
        <p>Manual entry. Type each detail exactly as printed on the Aadhaar card.</p>
      </div>
    );
  }

  if (ocr.status === 'failed') {
    return (
      <div role="alert" className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div className="flex-1">
          <p className="font-medium">Text could not be read from the photo.</p>
          <p className="mt-0.5">{ocr.error || 'Enter the details manually, or retake a clearer photo and try again.'}</p>
        </div>
        {onRerun && (
          <button type="button" className="btn-secondary shrink-0" onClick={onRerun} disabled={rerunDisabled}>
            <RefreshCcw className="h-4 w-4" aria-hidden="true" />
            Retry
          </button>
        )}
      </div>
    );
  }

  if (ocr.status !== 'done' || !ocr.result) return null;

  const { result } = ocr;
  const lowOverall = result.overallConfidence < LOW_CONFIDENCE_THRESHOLD || !result.foundAny;
  const tone = lowOverall || result.lowConfidence.length ? 'amber' : 'brand';

  return (
    <div
      role="status"
      className={`rounded-lg border p-4 text-sm ${
        tone === 'amber' ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-brand-200 bg-brand-50 text-brand-900'
      }`}
    >
      <div className="flex items-start gap-3">
        {tone === 'amber' ? (
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        ) : (
          <ScanText className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          <p className="font-medium">
            {lowOverall
              ? `Low OCR confidence (${result.overallConfidence}%). Treat every value as a guess.`
              : `Details pre-filled by OCR (confidence ${result.overallConfidence}%).`}
          </p>
          <p className="mt-0.5">
            OCR makes mistakes. Compare every field with the card and correct it before continuing.
            {result.lowConfidence.length > 0 && ' Fields highlighted in amber are the least certain.'}
          </p>
          {result.warnings.length > 0 && (
            <ul className="mt-2 list-disc space-y-0.5 pl-5">
              {result.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}
        </div>
        {onRerun && (
          <button type="button" className="btn-ghost shrink-0" onClick={onRerun} disabled={rerunDisabled} title="Run OCR again">
            <RefreshCcw className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Re-run</span>
          </button>
        )}
      </div>
      {ocr.stale && (
        <p className="mt-3 flex items-center gap-2 border-t border-amber-200 pt-3 text-amber-900">
          <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
          The photo was changed after OCR ran. Re-run OCR or check the fields against the new photo.
        </p>
      )}
    </div>
  );
}
