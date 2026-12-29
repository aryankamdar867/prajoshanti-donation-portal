import { Link } from 'react-router-dom';
import { ClipboardList, FileSpreadsheet, Ticket, UserPlus } from 'lucide-react';
import Card from '../common/Card';

const ACTIONS = [
  { to: '/beneficiaries/register', label: 'Register beneficiary', description: 'Add a new woman', icon: UserPlus },
  { to: '/lottery', label: 'Monthly lottery', description: 'Conduct or view this month', icon: Ticket },
  { to: '/distribution', label: 'Distribute ration', description: 'Record collections', icon: ClipboardList },
  { to: '/reports', label: 'Reports & exports', description: 'Download data', icon: FileSpreadsheet },
];

export default function QuickActions() {
  return (
    <Card title="Quick actions" bodyClassName="p-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {ACTIONS.map(({ to, label, description, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className="flex items-center gap-3 rounded-lg border border-slate-200 px-4 py-3 transition-colors hover:border-brand-300 hover:bg-brand-50/60"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-700 text-white">
              <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-slate-900">{label}</span>
              <span className="block truncate text-xs text-slate-500">{description}</span>
            </span>
          </Link>
        ))}
      </div>
    </Card>
  );
}
