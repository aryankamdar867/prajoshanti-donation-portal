import { Loader2 } from 'lucide-react';

export default function Spinner({ className = 'h-5 w-5', label = 'Loading' }) {
  return (
    <span role="status" className="inline-flex items-center">
      <Loader2 className={`animate-spin text-brand-700 ${className}`} aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  );
}
