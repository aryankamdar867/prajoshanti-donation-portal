import { useEffect, useRef, useState } from 'react';
import { Camera, EyeOff, ImageUp, Loader2, Lock, RefreshCcw, ShieldCheck, SquareDashedMousePointer, Trash2 } from 'lucide-react';
import CameraCapture, { isLiveCameraSupported } from './CameraCapture';
import ManualMaskEditor from './ManualMaskEditor';
import { prepareDocumentImage } from '../../utils/image';
import { applyManualMask, secureAadhaarImage } from '../../services/masking';

const TIPS = [
  'Front side of the card, showing name, date of birth and Aadhaar number',
  'Card flat on a dark surface, filling most of the frame',
  'Good light, no glare or shadows across the text',
  'Hold steady — a blurred photo cannot be read or masked',
];

/**
 * Section A: capture or upload the Aadhaar card photo. Every photo is masked
 * on this device (first 8 digits + QR codes) before the parent ever receives
 * it; the parent only gets the masked JPEG via
 *   onImage({ blob, method: 'auto'|'manual', ocr, qrCodesMasked, lastFourVisible }, { sameCard })
 * or onImage(null). The unmasked photo is never passed out of this component.
 */
export default function AadhaarCapture({ image, onImage, onPhaseChange, error, disabled = false }) {
  const uploadRef = useRef(null);
  const nativeCameraRef = useRef(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [phase, setPhase] = useState('idle'); // idle | processing | manual | confirm
  const [stage, setStage] = useState('');
  const [localError, setLocalError] = useState('');
  // Manual masking session. `image` here is UNMASKED and stays in memory only.
  const [manual, setManual] = useState(null);
  const [checking, setChecking] = useState(false);
  const [problems, setProblems] = useState([]);
  const [confirm, setConfirm] = useState(null); // { blob, url }
  const [attested, setAttested] = useState(false);

  const busy = disabled || phase === 'processing';

  const confirmUrlRef = useRef(null);

  useEffect(() => {
    onPhaseChange?.(phase);
  }, [phase, onPhaseChange]);

  // Release anything sensitive if the component goes away mid-session.
  useEffect(
    () => () => {
      if (confirmUrlRef.current) URL.revokeObjectURL(confirmUrlRef.current);
    },
    [],
  );

  const endManual = () => {
    if (confirmUrlRef.current) URL.revokeObjectURL(confirmUrlRef.current);
    confirmUrlRef.current = null;
    setManual(null); // drops the reference to the unmasked image
    setConfirm(null);
    setProblems([]);
    setAttested(false);
    setPhase('idle');
  };

  const accept = async (file) => {
    setPhase('processing');
    setStage('Preparing the photo');
    setLocalError('');
    try {
      let prepared = await prepareDocumentImage(file);
      const result = await secureAadhaarImage(prepared, { onProgress: setStage });
      prepared = null;
      if (result.status === 'masked') {
        onImage({
          blob: result.blob,
          method: 'auto',
          ocr: result.ocr,
          qrCodesMasked: result.qrCodesMasked,
          lastFourVisible: result.lastFourVisible,
        });
        setPhase('idle');
      } else {
        onImage(null);
        setManual({ ...result, mode: 'manual' });
        setPhase('manual');
      }
    } catch (err) {
      setLocalError(err.message || 'The image could not be processed.');
      setPhase('idle');
    }
  };

  const handleFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // releases the File reference held by the input
    if (file) accept(file);
  };

  const openCamera = () => {
    if (isLiveCameraSupported()) setCameraOpen(true);
    else nativeCameraRef.current?.click();
  };

  const hideMore = () => {
    setManual({ mode: 'extra', image: image.blob, suggestions: [], digits: null, ocr: null });
    setProblems([]);
    setPhase('manual');
  };

  const applyMask = async ({ rects, rotation }) => {
    setChecking(true);
    setProblems([]);
    try {
      const result = await applyManualMask(manual.image, rects, { rotation, digits: manual.digits });
      if (!result.ok) {
        setProblems(result.problems);
        return;
      }
      const url = URL.createObjectURL(result.blob);
      confirmUrlRef.current = url;
      setConfirm({ blob: result.blob, url, lastFourVisible: result.lastFourVisible });
      setAttested(false);
      setPhase('confirm');
    } catch (err) {
      setProblems([err.message || 'The mask could not be applied.']);
    } finally {
      setChecking(false);
    }
  };

  const useConfirmed = () => {
    if (manual.mode === 'extra') {
      onImage({ ...image, blob: confirm.blob }, { sameCard: true });
    } else {
      onImage({ blob: confirm.blob, method: 'manual', ocr: manual.ocr, qrCodesMasked: 0, lastFourVisible: confirm.lastFourVisible });
    }
    endManual();
  };

  const shownError = localError || error;

  if (phase === 'manual' && manual) {
    const isExtra = manual.mode === 'extra';
    return (
      <ManualMaskEditor
        key={isExtra ? 'extra' : 'manual'}
        imageBlob={manual.image}
        initialRects={manual.suggestions}
        title={isExtra ? 'Hide more areas' : 'Manual masking required — upload blocked'}
        problems={problems}
        busy={checking}
        onApply={applyMask}
        onCancel={() => {
          endManual();
        }}
      >
        {isExtra ? (
          <p>Drag boxes over anything else that must not be stored, such as a QR code. Masks can only be added, not removed.</p>
        ) : (
          <>
            <p>{manual.message} The photo has not been uploaded.</p>
            <p>
              Drag a box over the <strong>first 8 digits</strong> of the Aadhaar number everywhere it appears, and over any
              QR code. Leave the last 4 digits visible. Use <em>Rotate</em> if the photo is sideways.
              {manual.suggestions?.length > 0 && ' Suggested boxes are already drawn — check and adjust them.'}
            </p>
          </>
        )}
      </ManualMaskEditor>
    );
  }

  if (phase === 'confirm' && confirm) {
    return (
      <div className="space-y-4">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-900/5">
          <img src={confirm.url} alt="Masked Aadhaar card" className="mx-auto max-h-80 w-auto object-contain" draggable={false} />
        </div>
        <p className="flex items-start gap-2 text-sm text-brand-800">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          Re-reading the masked photo found no readable Aadhaar number or QR code.
        </p>
        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 text-sm text-slate-800">
          <input
            type="checkbox"
            checked={attested}
            onChange={(e) => setAttested(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-brand-700 focus:ring-brand-600"
          />
          <span>I have checked this photo: the first 8 digits of the Aadhaar number are completely hidden everywhere they appear.</span>
        </label>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className="btn-secondary" onClick={() => setPhase('manual')}>
            Back to editing
          </button>
          <button type="button" className="btn-primary" onClick={useConfirmed} disabled={!attested}>
            Use this masked photo
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <input ref={uploadRef} type="file" accept="image/*" className="hidden" onChange={handleFile} data-testid="aadhaar-upload" />
      <input ref={nativeCameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleFile} />

      {phase === 'processing' ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-12 text-center" role="status">
          <Loader2 className="h-8 w-8 animate-spin text-brand-700" aria-hidden="true" />
          <p className="text-sm font-medium text-slate-800">{stage || 'Securing the photo'}…</p>
          <p className="max-w-sm text-xs text-slate-500">
            The Aadhaar number is being located and masked on this device. Nothing is uploaded until masking succeeds and you
            confirm the registration.
          </p>
        </div>
      ) : image?.url ? (
        <div className="space-y-3">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-900/5">
            <img src={image.url} alt="Masked Aadhaar card" className="mx-auto max-h-80 w-auto object-contain" draggable={false} />
          </div>
          <div className="rounded-lg border border-brand-200 bg-brand-50 p-3 text-sm text-brand-900" data-testid="masking-status">
            <p className="flex items-start gap-2 font-medium">
              <EyeOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {image.method === 'auto'
                ? 'First 8 Aadhaar digits masked automatically and checked by re-reading the photo.'
                : 'First 8 Aadhaar digits masked manually by the administrator and checked.'}
            </p>
            {image.qrCodesMasked > 0 && <p className="mt-1 pl-6">QR code covered as well (it can contain the full number).</p>}
            <p className="mt-1 pl-6 text-xs text-brand-800/80">Only this masked photo will be uploaded. The original was discarded.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary" onClick={openCamera} disabled={busy}>
              <RefreshCcw className="h-4 w-4" aria-hidden="true" />
              Retake
            </button>
            <button type="button" className="btn-secondary" onClick={() => uploadRef.current?.click()} disabled={busy}>
              <ImageUp className="h-4 w-4" aria-hidden="true" />
              Replace with upload
            </button>
            <button type="button" className="btn-secondary" onClick={hideMore} disabled={busy}>
              <SquareDashedMousePointer className="h-4 w-4" aria-hidden="true" />
              Hide more areas
            </button>
            <button type="button" className="btn-ghost text-red-600 hover:bg-red-50 hover:text-red-700" onClick={() => onImage(null)} disabled={busy}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Remove
            </button>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:col-span-3">
            <button
              type="button"
              onClick={openCamera}
              disabled={busy}
              className="flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-brand-300 bg-brand-50/50 px-4 py-8 text-center transition hover:border-brand-500 hover:bg-brand-50 disabled:opacity-60"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-700 text-white">
                <Camera className="h-6 w-6" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-semibold text-slate-900">Open camera</span>
                <span className="block text-xs text-slate-500">Webcam or phone camera</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => uploadRef.current?.click()}
              disabled={busy}
              className="flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-slate-300 bg-white px-4 py-8 text-center transition hover:border-brand-400 hover:bg-slate-50 disabled:opacity-60"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-700">
                <ImageUp className="h-6 w-6" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-semibold text-slate-900">Upload photo</span>
                <span className="block text-xs text-slate-500">JPEG, PNG, WebP or HEIC · up to 15 MB</span>
              </span>
            </button>
          </div>
          <div className="rounded-xl bg-slate-50 p-4 lg:col-span-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">For a readable photo</p>
            <ul className="mt-2 space-y-1.5">
              {TIPS.map((tip) => (
                <li key={tip} className="flex gap-2 text-sm text-slate-600">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-600" aria-hidden="true" />
                  {tip}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {shownError && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {shownError}
        </p>
      )}

      <p className="mt-4 flex items-start gap-2 text-xs text-slate-500">
        <Lock className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Before anything is stored, the first 8 digits of the Aadhaar number and any QR code are blacked out on this device.
        Only the masked photo is uploaded, to a private bucket viewable by the administrator through 60-second links. The
        original photo, location and camera details are discarded.
      </p>

      <CameraCapture
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(blob) => {
          setCameraOpen(false);
          accept(blob);
        }}
      />
    </div>
  );
}
