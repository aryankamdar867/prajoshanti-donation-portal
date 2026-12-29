import { Settings, ShieldCheck } from 'lucide-react';
import ComingSoon from '../../components/common/ComingSoon';
import { useAuth } from '../../hooks/useAuth';

export default function SettingsPage() {
  const { user } = useAuth();

  return (
    <div className="space-y-6">
      <ComingSoon
        title="Settings"
        description="Portal and account configuration."
        icon={Settings}
        planned={[
          'Change administrator password',
          'Default ration quantity and unit',
          'Lottery target size (default 200)',
          'Session and security preferences',
        ]}
      />
      <div className="card p-5">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
            <ShieldCheck className="h-[18px] w-[18px]" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900">Administrator account</p>
            <p className="truncate text-sm text-slate-500">{user?.email}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
