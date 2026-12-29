import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Loader2, PenLine, ScanText, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import PageHeader from '../../components/common/PageHeader';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import RegistrationSteps from '../../components/beneficiaries/RegistrationSteps';
import AadhaarCapture from '../../components/beneficiaries/AadhaarCapture';
import OcrSummary from '../../components/beneficiaries/OcrSummary';
import PersonalDetailsFields from '../../components/beneficiaries/PersonalDetailsFields';
import HouseholdDetailsFields from '../../components/beneficiaries/HouseholdDetailsFields';
import RegistrationReview from '../../components/beneficiaries/RegistrationReview';
import RegistrationSuccess from '../../components/beneficiaries/RegistrationSuccess';
import { extractAadhaarDetails } from '../../services/ocr';
import {
  checkAadhaarDuplicate,
  DuplicateBeneficiaryError,
  findPossibleDuplicates,
  newSubmissionId,
  registerBeneficiary,
  removeUnreferencedImage,
  uploadAadhaarImage,
} from '../../services/beneficiaryService';
import {
  EMPTY_BENEFICIARY,
  personalWarnings,
  validateHousehold,
  validatePersonal,
} from '../../utils/beneficiary';
import { isValidAadhaar, normaliseAadhaar } from '../../utils/aadhaar';
import { CONSENT_STATEMENTS } from '../../utils/constants';

const STEPS = [
  { title: 'Aadhaar document', subtitle: 'Capture or upload' },
  { title: 'Personal details', subtitle: 'OCR & corrections' },
  { title: 'Household details', subtitle: 'Entered by admin' },
  { title: 'Review & confirm', subtitle: 'Consent & save' },
];

const OCR_STAGE_LABELS = {
  'preparing image': 'Preparing image',
  'loading tesseract core': 'Loading OCR engine',
  'initializing tesseract': 'Starting OCR engine',
  'loading language traineddata': 'Loading English text model',
  'initializing api': 'Starting OCR engine',
  'recognizing text': 'Reading text from the card',
};

const INITIAL_OCR = { status: 'idle', progress: 0, stage: '', result: null, stale: false, error: '' };
const INITIAL_DUPLICATE = { loading: false, aadhaar: null, possible: [], error: '', key: '' };

function StepCard({ title, description, children, footer }) {
  return (
    <section className="card">
      <header className="border-b border-slate-100 px-5 py-4 sm:px-6">
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
      </header>
      <div className="p-5 sm:p-6">{children}</div>
      {footer && <footer className="flex flex-col-reverse gap-2 border-t border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">{footer}</footer>}
    </section>
  );
}

export default function RegisterBeneficiaryPage() {
  const [step, setStep] = useState(0);
  const [maxReached, setMaxReached] = useState(0);
  const [attempted, setAttempted] = useState({});
  const [image, setImage] = useState(null); // MASKED photo only: { blob, url, method, qrCodesMasked, lastFourVisible }
  const [values, setValues] = useState(EMPTY_BENEFICIARY);
  const [ocr, setOcr] = useState(INITIAL_OCR);
  const [consent, setConsent] = useState({});
  const [duplicate, setDuplicate] = useState(INITIAL_DUPLICATE);
  const [ackDuplicate, setAckDuplicate] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(null);
  const [capturePhase, setCapturePhase] = useState('idle'); // idle | processing | manual | confirm

  const submissionIdRef = useRef(newSubmissionId());
  const submittingRef = useRef(false);
  const touchedRef = useRef(new Set());
  const ocrRunRef = useRef(0);
  const imageUrlRef = useRef(null);
  // OCR read from the UNMASKED photo during masking (holds the full number).
  // Used once by "Read details from card", then dropped.
  const prefetchedOcrRef = useRef(null);

  // ---------------------------------------------------------------- image
  const replaceImage = useCallback((payload, { sameCard = false } = {}) => {
    if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
    const url = payload ? URL.createObjectURL(payload.blob) : null;
    imageUrlRef.current = url;
    setImage(
      payload
        ? { blob: payload.blob, url, method: payload.method, qrCodesMasked: payload.qrCodesMasked ?? 0, lastFourVisible: payload.lastFourVisible ?? null }
        : null,
    );
    if (sameCard) return; // extra masking on the same photo
    prefetchedOcrRef.current = payload?.ocr ?? null;
    setOcr((current) => (current.status === 'done' ? { ...current, stale: true } : current));
  }, []);

  useEffect(
    () => () => {
      if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
    },
    [],
  );

  const isDirty = Boolean(image) || Object.entries(values).some(([key, value]) => value !== EMPTY_BENEFICIARY[key]);

  useEffect(() => {
    if (!isDirty || success) return undefined;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isDirty, success]);

  // ---------------------------------------------------------------- values
  const handleChange = useCallback((key, value) => {
    touchedRef.current.add(key);
    setValues((current) => ({ ...current, [key]: value }));
  }, []);

  const personalErrors = useMemo(() => validatePersonal(values), [values]);
  const householdErrors = useMemo(() => validateHousehold(values), [values]);
  const warnings = useMemo(() => personalWarnings(values), [values]);

  const stepErrors = useCallback(
    (index) => {
      if (index === 0) return image ? {} : { image: 'Capture or upload a photo of the Aadhaar card to continue.' };
      if (index === 1) return personalErrors;
      if (index === 2) return householdErrors;
      return {};
    },
    [image, personalErrors, householdErrors],
  );

  // ---------------------------------------------------------------- navigation
  const goTo = useCallback((index) => {
    setStep(index);
    setMaxReached((current) => Math.max(current, index));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const goNext = () => {
    const errors = stepErrors(step);
    if (Object.keys(errors).length) {
      setAttempted((current) => ({ ...current, [step]: true }));
      const first = Object.keys(errors)[0];
      document.getElementById(first)?.focus();
      toast.error('Please correct the highlighted fields.');
      return;
    }
    goTo(step + 1);
  };

  // ---------------------------------------------------------------- OCR
  const runOcr = async () => {
    if (!image) {
      setAttempted((current) => ({ ...current, 0: true }));
      return;
    }
    const runId = ++ocrRunRef.current;
    setOcr({ ...INITIAL_OCR, status: 'running', stage: 'Preparing image' });
    try {
      // The masking step already read the unmasked photo; use that once.
      // Later re-runs can only read the masked photo (no first 8 digits).
      const prefetched = prefetchedOcrRef.current;
      prefetchedOcrRef.current = null;
      const result =
        prefetched ??
        (await extractAadhaarDetails(image.blob, {
          numberMasked: true,
          onProgress: ({ status, progress }) => {
            if (ocrRunRef.current !== runId) return;
            setOcr((current) => ({
              ...current,
              stage: OCR_STAGE_LABELS[status] ?? current.stage,
              progress: status === 'recognizing text' ? progress : current.progress,
            }));
          },
        }));
      if (ocrRunRef.current !== runId) return; // admin skipped to manual entry
      setValues((current) => {
        const next = { ...current };
        for (const [key, value] of Object.entries(result.fields)) {
          // Never overwrite something the admin typed or corrected.
          if (value && !touchedRef.current.has(key)) next[key] = value;
        }
        return next;
      });
      setOcr({ ...INITIAL_OCR, status: 'done', result });
      if (!result.foundAny) toast.error('No details could be read. Please enter them manually.');
      goTo(1);
    } catch (error) {
      if (ocrRunRef.current !== runId) return;
      if (import.meta.env.DEV) console.warn('[ocr] failed:', error?.message);
      setOcr({ ...INITIAL_OCR, status: 'failed', error: 'The OCR engine could not process this photo. Enter the details manually.' });
      goTo(1);
    }
  };

  const skipOcr = () => {
    ocrRunRef.current += 1; // ignore any OCR still running
    prefetchedOcrRef.current = null; // discard OCR data the admin chose not to use
    setOcr((current) => (current.status === 'done' ? current : { ...INITIAL_OCR, status: 'skipped' }));
    if (!image) {
      setAttempted((current) => ({ ...current, 0: true }));
      return;
    }
    goTo(1);
  };

  // ---------------------------------------------------------------- duplicates (review step)
  const duplicateKey = `${normaliseAadhaar(values.aadhaar_number)}|${values.full_name.trim().toLowerCase()}|${values.date_of_birth}`;

  useEffect(() => {
    if (step !== 3 || duplicate.key === duplicateKey) return undefined;
    let cancelled = false;
    setAckDuplicate(false);
    setDuplicate({ ...INITIAL_DUPLICATE, loading: true, key: duplicateKey });
    (async () => {
      const [aadhaar, possible] = await Promise.allSettled([
        isValidAadhaar(values.aadhaar_number) ? checkAadhaarDuplicate(values.aadhaar_number) : Promise.resolve(null),
        findPossibleDuplicates(values),
      ]);
      if (cancelled) return;
      const errors = [aadhaar, possible].filter((r) => r.status === 'rejected').map((r) => r.reason?.message);
      setDuplicate({
        loading: false,
        key: duplicateKey,
        aadhaar: aadhaar.status === 'fulfilled' ? aadhaar.value : null,
        possible: possible.status === 'fulfilled' ? possible.value : [],
        error: errors.join(' '),
      });
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, duplicateKey]);

  // ---------------------------------------------------------------- submit
  const allConsented = CONSENT_STATEMENTS.every((_, index) => consent[index]);
  const blockedByDuplicate = Boolean(duplicate.aadhaar?.duplicate);
  const needsAck = duplicate.possible.length > 0 && !ackDuplicate;
  const formValid = image && !Object.keys(personalErrors).length && !Object.keys(householdErrors).length;
  const canSubmit = formValid && allConsented && !blockedByDuplicate && !needsAck && !duplicate.loading && !submitting;

  const requestSubmit = () => {
    if (!formValid) {
      const firstBad = [0, 1, 2].find((index) => Object.keys(stepErrors(index)).length);
      setAttempted((current) => ({ ...current, [firstBad]: true }));
      goTo(firstBad);
      toast.error('Some details are missing or invalid.');
      return;
    }
    if (!allConsented) {
      toast.error('Confirm all consent statements first.');
      return;
    }
    setConfirmOpen(true);
  };

  const submit = async () => {
    if (submittingRef.current) return; // guards double clicks / repeated Enter
    submittingRef.current = true;
    setSubmitting(true);
    let uploadedPath = null;
    try {
      uploadedPath = await uploadAadhaarImage(submissionIdRef.current, image.blob);
      const result = await registerBeneficiary(values, {
        submissionId: submissionIdRef.current,
        imagePath: uploadedPath,
        ocrAssisted: ocr.status === 'done',
        imageMasking: image.method,
      });
      setConfirmOpen(false);
      setSuccess({ ...result, full_name: values.full_name.trim() });
      // Discard everything, including the full Aadhaar number, from memory.
      setValues(EMPTY_BENEFICIARY);
      replaceImage(null);
      setConsent({});
      toast.success(`Registered as ${result.beneficiary_code}`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      // Remove the upload unless a beneficiary already references it (the
      // storage policy refuses to delete linked documents).
      if (uploadedPath) removeUnreferencedImage(uploadedPath);
      setConfirmOpen(false);
      if (error instanceof DuplicateBeneficiaryError) {
        setDuplicate((current) => ({
          ...current,
          aadhaar: { enabled: true, duplicate: true, beneficiary_code: error.existingCode },
        }));
      }
      toast.error(error.message || 'Registration failed. Please try again.', { duration: 6000 });
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const registerAnother = () => {
    submissionIdRef.current = newSubmissionId();
    touchedRef.current = new Set();
    prefetchedOcrRef.current = null;
    ocrRunRef.current += 1;
    replaceImage(null);
    setValues(EMPTY_BENEFICIARY);
    setOcr(INITIAL_OCR);
    setConsent({});
    setDuplicate(INITIAL_DUPLICATE);
    setAckDuplicate(false);
    setAttempted({});
    setSuccess(null);
    setStep(0);
    setMaxReached(0);
    window.scrollTo({ top: 0 });
  };

  // ---------------------------------------------------------------- render
  if (success) {
    return (
      <div>
        <PageHeader title="Beneficiary Registration" description="Register a new woman beneficiary." />
        <RegistrationSuccess result={success} onRegisterAnother={registerAnother} />
      </div>
    );
  }

  const shown = (index) => (attempted[index] ? stepErrors(index) : {});
  const ocrRunning = ocr.status === 'running';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Beneficiary Registration"
        description="Capture the Aadhaar card, confirm the details and register the beneficiary."
      />

      <RegistrationSteps steps={STEPS} current={step} maxReached={maxReached} onSelect={goTo} />

      {step === 0 && (
        <StepCard
          title="A. Aadhaar document"
          description="Photograph the front of the Aadhaar card with the camera, or upload an existing photo."
          footer={
            capturePhase !== 'idle' ? (
              <p className="w-full text-sm text-slate-500" role="status">
                {capturePhase === 'processing'
                  ? 'Securing the photo…'
                  : 'Finish masking the photo above to continue. Nothing has been uploaded.'}
              </p>
            ) : ocrRunning ? (
              <div className="w-full">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="flex items-center gap-2 text-slate-700">
                    <Loader2 className="h-4 w-4 animate-spin text-brand-700" aria-hidden="true" />
                    {ocr.stage || 'Reading the card'}…
                  </span>
                  <button type="button" className="btn-ghost" onClick={skipOcr}>
                    Skip — enter manually
                  </button>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ocr.progress * 100)}>
                  <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${Math.max(5, ocr.progress * 100)}%` }} />
                </div>
                <p className="mt-2 text-xs text-slate-500">OCR runs on this device. The photo is not sent to any OCR service.</p>
              </div>
            ) : (
              <>
                <button type="button" className="btn-secondary" onClick={skipOcr}>
                  <PenLine className="h-4 w-4" aria-hidden="true" />
                  Enter details manually
                </button>
                <button type="button" className="btn-primary" onClick={runOcr}>
                  <ScanText className="h-4 w-4" aria-hidden="true" />
                  Read details from card
                </button>
              </>
            )
          }
        >
          <AadhaarCapture image={image} onImage={replaceImage} onPhaseChange={setCapturePhase} error={shown(0).image} disabled={ocrRunning} />
        </StepCard>
      )}

      {step === 1 && (
        <StepCard
          title="B. Personal details"
          description="Check every value against the card. Correct anything that is wrong."
          footer={
            <>
              <button type="button" className="btn-secondary" onClick={() => goTo(0)}>
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back
              </button>
              <button type="button" className="btn-primary" onClick={goNext}>
                Continue
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </>
          }
        >
          <div className="space-y-5">
            <OcrSummary ocr={ocr} onRerun={image && ocr.status !== 'skipped' ? runOcr : undefined} rerunDisabled={ocrRunning} />
            {ocrRunning && (
              <p className="flex items-center gap-2 text-sm text-slate-600">
                <Loader2 className="h-4 w-4 animate-spin text-brand-700" aria-hidden="true" />
                {ocr.stage || 'Reading the card'}…
              </p>
            )}
            <div className="grid gap-6 lg:grid-cols-3">
              <div className="lg:col-span-2">
                <PersonalDetailsFields
                  values={values}
                  errors={shown(1)}
                  warnings={warnings}
                  lowConfidence={ocr.status === 'done' ? ocr.result.lowConfidence.filter((key) => !touchedRef.current.has(key)) : []}
                  onChange={handleChange}
                  showAadhaar
                  disabled={ocrRunning}
                />
              </div>
              {image && (
                <aside className="lg:sticky lg:top-24 lg:self-start">
                  <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">Compare with the card</p>
                  <img src={image.url} alt="Masked Aadhaar card for comparison" className="w-full rounded-lg border border-slate-200 object-contain" draggable={false} />
                  <p className="mt-2 text-xs text-slate-500">
                    The first 8 digits are masked in this photo. Check the Aadhaar number against the physical card.
                  </p>
                </aside>
              )}
            </div>
          </div>
        </StepCard>
      )}

      {step === 2 && (
        <StepCard
          title="C. Household & other details"
          description="Ask the beneficiary and enter these details."
          footer={
            <>
              <button type="button" className="btn-secondary" onClick={() => goTo(1)}>
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back
              </button>
              <button type="button" className="btn-primary" onClick={goNext}>
                Review
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </>
          }
        >
          <HouseholdDetailsFields values={values} errors={shown(2)} onChange={handleChange} />
        </StepCard>
      )}

      {step === 3 && (
        <StepCard
          title="D. Review & confirm"
          description="Check everything once more. The beneficiary ID is assigned automatically when you register."
          footer={
            <>
              <button type="button" className="btn-secondary" onClick={() => goTo(2)} disabled={submitting}>
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back
              </button>
              <button type="button" className="btn-primary" onClick={requestSubmit} disabled={!canSubmit}>
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ShieldCheck className="h-4 w-4" aria-hidden="true" />}
                Register beneficiary
              </button>
            </>
          }
        >
          <RegistrationReview
            values={values}
            imageUrl={image?.url}
            onEditStep={goTo}
            duplicate={duplicate}
            consent={consent}
            onConsentChange={(index, checked) => setConsent((current) => ({ ...current, [index]: checked }))}
            acknowledgePossibleDuplicate={ackDuplicate}
            onAcknowledgeChange={setAckDuplicate}
            ocrStatus={ocr.status}
          />
        </StepCard>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title={`Register ${values.full_name.trim() || 'this beneficiary'}?`}
        confirmLabel={submitting ? 'Registering…' : 'Yes, register'}
        onConfirm={submit}
        onCancel={() => !submitting && setConfirmOpen(false)}
        busy={submitting}
      >
        <p>
          The Aadhaar photo will be stored in private storage and a beneficiary ID will be generated. Only the last four
          digits of the Aadhaar number are saved.
        </p>
      </ConfirmDialog>
    </div>
  );
}
