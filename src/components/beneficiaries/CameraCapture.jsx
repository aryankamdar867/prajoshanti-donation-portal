import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, Loader2, RefreshCcw, SwitchCamera, X } from 'lucide-react';

function describeCameraError(error) {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'The camera needs a secure (https) connection. Use "Upload photo" instead, or open the portal over https.';
  }
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera permission was denied. Allow camera access in the browser settings, or upload a photo instead.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera was found on this device. Upload a photo instead.';
    case 'NotReadableError':
      return 'The camera is being used by another application. Close it and try again.';
    default:
      return 'The camera could not be started. Upload a photo instead.';
  }
}

export function isLiveCameraSupported() {
  return typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && window.isSecureContext;
}

/**
 * Full-screen live camera (desktop webcam or phone camera) with a card guide.
 * Calls onCapture(blob) with a JPEG frame. All processing is local.
 */
export default function CameraCapture({ open, onClose, onCapture }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [devices, setDevices] = useState([]);
  const [deviceIndex, setDeviceIndex] = useState(-1); // -1 = let the browser pick the rear camera
  const [status, setStatus] = useState('idle'); // idle | starting | ready | error
  const [error, setError] = useState('');
  const [capturing, setCapturing] = useState(false);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const startStream = useCallback(async () => {
    stopStream();
    setStatus('starting');
    setError('');
    try {
      const device = devices[deviceIndex];
      const video = {
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        ...(device ? { deviceId: { exact: device.deviceId } } : { facingMode: { ideal: 'environment' } }),
      };
      const stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setStatus('ready');
      if (!devices.length) {
        const all = await navigator.mediaDevices.enumerateDevices();
        setDevices(all.filter((d) => d.kind === 'videoinput'));
      }
    } catch (err) {
      setError(describeCameraError(err));
      setStatus('error');
    }
  }, [deviceIndex, devices, stopStream]);

  useEffect(() => {
    if (!open) return undefined;
    if (!isLiveCameraSupported()) {
      setError(describeCameraError());
      setStatus('error');
      return undefined;
    }
    startStream();
    return stopStream;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, deviceIndex]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => event.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleCapture = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    setCapturing(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.95));
      canvas.width = 0;
      canvas.height = 0;
      stopStream();
      if (blob) onCapture(blob);
    } finally {
      setCapturing(false);
    }
  };

  const switchCamera = () => setDeviceIndex((index) => (index + 1) % Math.max(1, devices.length));

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-950" role="dialog" aria-modal="true" aria-label="Capture Aadhaar card">
      <div className="flex items-center justify-between px-4 py-3 text-white">
        <p className="text-sm font-medium">Capture the front of the Aadhaar card</p>
        <button type="button" onClick={onClose} className="rounded-md p-2 hover:bg-white/10" aria-label="Close camera">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="relative flex flex-1 items-center justify-center overflow-hidden">
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <video ref={videoRef} playsInline muted autoPlay className="max-h-full max-w-full object-contain" />

        {status === 'ready' && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
            <div className="aspect-[1.586] w-full max-w-xl rounded-2xl border-2 border-dashed border-white/80 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]" />
          </div>
        )}

        {status === 'starting' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white">
            <Loader2 className="h-8 w-8 animate-spin" aria-hidden="true" />
            <p className="text-sm">Starting camera…</p>
          </div>
        )}

        {status === 'error' && (
          <div className="absolute inset-0 flex items-center justify-center p-6">
            <div className="max-w-sm rounded-xl bg-white p-6 text-center">
              <p className="text-sm text-slate-700">{error}</p>
              <div className="mt-4 flex justify-center gap-2">
                <button type="button" className="btn-secondary" onClick={onClose}>
                  Close
                </button>
                {isLiveCameraSupported() && (
                  <button type="button" className="btn-primary" onClick={startStream}>
                    <RefreshCcw className="h-4 w-4" aria-hidden="true" />
                    Try again
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-center gap-6 px-4 pb-8 pt-4">
        <p className="hidden flex-1 text-xs text-slate-300 sm:block">
          Place the card flat inside the frame, in good light, with no glare on the text.
        </p>
        <button
          type="button"
          onClick={handleCapture}
          disabled={status !== 'ready' || capturing}
          className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-brand-600 text-white transition hover:bg-brand-500 disabled:opacity-50"
          aria-label="Take photo"
        >
          {capturing ? <Loader2 className="h-6 w-6 animate-spin" /> : <Camera className="h-6 w-6" />}
        </button>
        <div className="flex flex-1 justify-end">
          {devices.length > 1 && (
            <button
              type="button"
              onClick={switchCamera}
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-white hover:bg-white/10"
            >
              <SwitchCamera className="h-5 w-5" aria-hidden="true" />
              <span className="hidden sm:inline">Switch camera</span>
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
