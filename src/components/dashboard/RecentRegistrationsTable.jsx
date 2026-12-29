import { Link } from 'react-router-dom';
import { UserPlus, Users } from 'lucide-react';
import Card from '../common/Card';
import EmptyState from '../common/EmptyState';
import ErrorState from '../common/ErrorState';
import StatusBadge from '../common/StatusBadge';
import { formatDate } from '../../utils/formatters';
import { REGISTRATION_STATUS } from '../../utils/constants';

function SkeletonRows() {
  return Array.from({ length: 4 }).map((_, index) => (
    <tr key={index}>
      {Array.from({ length: 4 }).map((__, cell) => (
        <td key={cell} className="px-5 py-3.5">
          <div className="h-4 w-full max-w-[120px] animate-pulse rounded bg-slate-100" />
        </td>
      ))}
    </tr>
  ));
}

export default function RecentRegistrationsTable({ rows, loading, error, onRetry }) {
  const showTable = loading || rows.length > 0;

  return (
    <Card
      title="Recent registrations"
      description="Latest women registered in the portal"
      bodyClassName=""
      actions={
        rows.length > 0 && (
          <Link to="/beneficiaries" className="text-xs font-medium text-brand-700 hover:text-brand-800">
            View all
          </Link>
        )
      }
    >
      {error ? (
        <ErrorState compact title="Could not load registrations" message={error} onRetry={onRetry} />
      ) : !showTable ? (
        <EmptyState
          compact
          icon={Users}
          title="No beneficiaries registered yet"
          description="Registered women will appear here once registration begins."
          action={
            <Link to="/beneficiaries/register" className="btn-primary">
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              Register beneficiary
            </Link>
          }
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-5 py-2.5 font-medium">Code</th>
                <th scope="col" className="px-5 py-2.5 font-medium">Name</th>
                <th scope="col" className="px-5 py-2.5 font-medium">Registered</th>
                <th scope="col" className="px-5 py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <SkeletonRows />
              ) : (
                rows.map((row) => {
                  const status = REGISTRATION_STATUS[row.registration_status] ?? { label: row.registration_status, tone: 'slate' };
                  return (
                    <tr key={row.id} className="hover:bg-slate-50/60">
                      <td className="whitespace-nowrap px-5 py-3 font-mono text-xs text-slate-600">{row.beneficiary_code}</td>
                      <td className="max-w-[220px] truncate px-5 py-3 font-medium text-slate-900">
                        <Link to={`/beneficiaries/${row.id}`} className="hover:text-brand-700 hover:underline">
                          {row.full_name}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-slate-600">{formatDate(row.registration_date)}</td>
                      <td className="px-5 py-3">
                        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
