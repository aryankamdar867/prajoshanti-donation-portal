import { Link } from 'react-router-dom';
import { Ticket } from 'lucide-react';
import Card from '../common/Card';
import EmptyState from '../common/EmptyState';
import ErrorState from '../common/ErrorState';
import StatusBadge from '../common/StatusBadge';
import { DRAW_STATUS } from '../../utils/constants';
import { formatDate, formatNumber, monthYearLabel } from '../../utils/formatters';

export default function RecentLotteryResults({ draws, loading, error, onRetry }) {
  let body;
  if (loading) {
    body = (
      <ul className="divide-y divide-slate-100">
        {Array.from({ length: 3 }).map((_, index) => (
          <li key={index} className="px-5 py-4">
            <div className="h-4 w-32 animate-pulse rounded bg-slate-100" />
            <div className="mt-2 h-2 w-full animate-pulse rounded bg-slate-100" />
          </li>
        ))}
      </ul>
    );
  } else if (error) {
    body = <ErrorState compact title="Could not load lottery results" message={error} onRetry={onRetry} />;
  } else if (draws.length === 0) {
    body = (
      <EmptyState
        compact
        icon={Ticket}
        title="No lottery draws yet"
        description="Results of monthly lottery draws will be listed here."
      />
    );
  } else {
    body = (
      <ul className="divide-y divide-slate-100">
        {draws.map((draw) => {
          const status = DRAW_STATUS[draw.draw_status] ?? { label: draw.draw_status, tone: 'slate' };
          const target = draw.target_count || 200;
          const percent = Math.min(100, Math.round((draw.total_selected / target) * 100));
          const shortfall = Math.max(0, target - draw.total_selected);
          return (
            <li key={draw.id} className="px-5 py-4">
              <div className="flex items-center justify-between gap-2">
                <Link to={`/lottery/draws/${draw.id}`} className="text-sm font-medium text-slate-900 hover:text-brand-700 hover:underline">
                  {monthYearLabel(draw.draw_month, draw.draw_year)}
                </Link>
                <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                <span>
                  <span className="font-semibold tabular-nums text-slate-800">{formatNumber(draw.total_selected)}</span> of{' '}
                  {formatNumber(target)} selected
                </span>
                <span>{formatDate(draw.conducted_at || draw.created_at)}</span>
              </div>
              <div
                className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"
                role="progressbar"
                aria-valuenow={draw.total_selected}
                aria-valuemin={0}
                aria-valuemax={target}
                aria-label="Selection progress"
              >
                <div className="h-full rounded-full bg-brand-600" style={{ width: `${percent}%` }} />
              </div>
              {shortfall > 0 && draw.draw_status !== 'cancelled' && (
                <p className="mt-1.5 text-xs text-amber-700">Shortfall of {formatNumber(shortfall)}</p>
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <Card title="Recent lottery results" description="Latest monthly draws" bodyClassName="">
      {body}
    </Card>
  );
}
