import { Sprout } from 'lucide-react';
import { APP_NAME, APP_SUBTITLE } from '../../utils/constants';

export default function BrandMark({ inverted = false, showSubtitle = true }) {
  return (
    <div className="flex items-center gap-2.5">
      <div
        className={`flex h-9 w-9 items-center justify-center rounded-lg ${
          inverted ? 'bg-white/10 text-white' : 'bg-brand-700 text-white'
        }`}
      >
        <Sprout className="h-5 w-5" aria-hidden="true" />
      </div>
      <div className="leading-tight">
        <p className={`text-sm font-semibold ${inverted ? 'text-white' : 'text-slate-900'}`}>{APP_NAME}</p>
        {showSubtitle && (
          <p className={`text-xs ${inverted ? 'text-brand-200' : 'text-slate-500'}`}>{APP_SUBTITLE}</p>
        )}
      </div>
    </div>
  );
}
