import { useCallback, useEffect, useRef, useState } from 'react';
import { Eraser, Loader2, RotateCw, ShieldCheck, Undo2, X } from 'lucide-react';
import { decode, drawRotated, releaseCanvas } from '../../utils/image';

const MIN_SIZE = 6;

function normalise(a, b) {
  return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
}

/**
 * On-device editor: the administrator drags boxes over the first eight
 * Aadhaar digits (and any QR code). The image shown here never leaves the
 * browser; only the masked result produced by the parent is uploaded.
 */
export default function ManualMaskEditor({
  imageBlob,
  initialRects = [],
  title,
  children,
  problems = [],
  busy = false,
  busyLabel = 'Checking the mask…',
  onApply,
  onCancel,
}) {
  const canvasRef = useRef(null);
  const sourceRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [rotation, setRotation] = useState(0);
  const [rects, setRects] = useState(initialRects);
  const [draft, setDraft] = useState(null);
  const startRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    decode(imageBlob)
      .then((bitmap) => {
        if (cancelled) {
          bitmap.close?.();
          return;
        }
        sourceRef.current = bitmap;
        setReady(true);
      })
      .catch(() => setLoadError('The photo could not be opened for editing.'));
    return () => {
      cancelled = true;
      sourceRef.current?.close?.();
      sourceRef.current = null;
    };
  }, [imageBlob]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const source = sourceRef.current;
    if (!canvas || !source) return;
    const rotated = drawRotated(source, rotation);
    canvas.width = rotated.width;
    canvas.height = rotated.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(rotated, 0, 0);
    releaseCanvas(rotated);
    const line = Math.max(2, Math.round(canvas.width / 400));
    for (const r of draft ? [...rects, draft] : rects) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.82)';
      ctx.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
      ctx.setLineDash([line * 3, line * 2]);
      ctx.lineWidth = line;
      ctx.strokeStyle = '#ef4444';
      ctx.strokeRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    }
  }, [rects, draft, rotation]);

  useEffect(() => {
    if (ready) draw();
  }, [ready, draw]);

  // Clear the on-screen pixels when the editor closes.
  useEffect(
    () => () => {
      const canvas = canvasRef.current;
      if (canvas) releaseCanvas(canvas);
    },
    [],
  );

  const toImage = (event) => {
    const canvas = canvasRef.current;
    const box = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(canvas.width, ((event.clientX - box.left) * canvas.width) / box.width)),
      y: Math.max(0, Math.min(canvas.height, ((event.clientY - box.top) * canvas.height) / box.height)),
    };
  };

  const onPointerDown = (event) => {
    if (busy) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    startRef.current = toImage(event);
    setDraft(normalise(startRef.current, startRef.current));
  };
  const onPointerMove = (event) => {
    if (!startRef.current) return;
    setDraft(normalise(startRef.current, toImage(event)));
  };
  const onPointerUp = (event) => {
    if (!startRef.current) return;
    const rect = normalise(startRef.current, toImage(event));
    startRef.current = null;
    setDraft(null);
    if (rect.x1 - rect.x0 >= MIN_SIZE && rect.y1 - rect.y0 >= MIN_SIZE) setRects((current) => [...current, rect]);
  };

  const rotate = () => {
    setRotation((r) => (r + 90) % 360);
    setRects([]); // boxes belong to the previous orientation
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        <p className="font-semibold">{title}</p>
        <div className="mt-1 space-y-1">{children}</div>
      </div>

      {problems.length > 0 && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <p className="font-medium">The mask is not sufficient yet:</p>
          <ul className="mt-1 list-disc pl-5">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-900/5">
        {loadError ? (
          <p className="p-6 text-sm text-red-600">{loadError}</p>
        ) : (
          <canvas
            ref={canvasRef}
            data-testid="mask-canvas"
            className="mx-auto block max-h-[60vh] w-auto max-w-full cursor-crosshair touch-none select-none"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => {
              startRef.current = null;
              setDraft(null);
            }}
            aria-label="Aadhaar photo. Drag to draw a masking box."
            role="img"
          />
        )}
        {(!ready || busy) && !loadError && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 bg-white/70 text-sm text-slate-700">
            <Loader2 className="h-5 w-5 animate-spin text-brand-700" aria-hidden="true" />
            {busy ? busyLabel : 'Opening photo…'}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto text-xs text-slate-500" aria-live="polite">
          {rects.length} {rects.length === 1 ? 'box' : 'boxes'} drawn
        </span>
        <button type="button" className="btn-ghost" onClick={rotate} disabled={busy}>
          <RotateCw className="h-4 w-4" aria-hidden="true" />
          Rotate
        </button>
        <button type="button" className="btn-ghost" onClick={() => setRects((r) => r.slice(0, -1))} disabled={busy || !rects.length}>
          <Undo2 className="h-4 w-4" aria-hidden="true" />
          Undo
        </button>
        <button type="button" className="btn-ghost" onClick={() => setRects([])} disabled={busy || !rects.length}>
          <Eraser className="h-4 w-4" aria-hidden="true" />
          Clear
        </button>
      </div>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" className="btn-secondary" onClick={onCancel} disabled={busy}>
          <X className="h-4 w-4" aria-hidden="true" />
          Cancel
        </button>
        <button type="button" className="btn-primary" onClick={() => onApply({ rects, rotation })} disabled={busy || !ready || !rects.length}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ShieldCheck className="h-4 w-4" aria-hidden="true" />}
          Apply mask and check
        </button>
      </div>
    </div>
  );
}
