import { Link } from 'react-router-dom';
import { ArrowRight, Dices, Eye } from 'lucide-react';
import Card from '../common/Card';
import ErrorState from '../common/ErrorState';
import StatusBadge from '../common/StatusBadge';
import { PRIORITY_CATEGORY } from '../../utils/constants';
import { formatDate, formatNumber, monthYearLabel } from '../../utils/formatters';

function Figure({ label, value }) {
  return (
    <div>
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-lg font-semibold tabular-nums text-slate-900">{value}</p>
    </div>
  );
}

/** This month's lottery: status, selection breakdown, collections, and a quick action. */
export default function LotteryStatusCard({ lottery, eligible, loading, error, onRetry }) {
  if (error) {
    return (
      <Card title="This month's lottery">
        <ErrorState compact title="Could not load the lottery status" message={error} onRetry={onRetry} />
      </Card>
    );
  }
  if (loading) {
    return (
      <Card title="This month's lottery">
        <div className="h-24 animate-pulse rounded bg-slate-100" aria-label="Loading" />
      </Card>
    );
  }
  if (!lottery) {
    // The database has not been updated with the lottery module (migration 007).
    return (
      <Card title="This month's lottery">
        <p className="text-sm text-slate-600">
          Lottery status is unavailable. Apply database migration 007 in Supabase, then refresh.
        </p>
      </Card>
    );
  }

  const { draw, target, year, month } = lottery;
  const label = monthYearLabel(month, year);

  if (!draw) {
    return (
      <Card
        title="This month's lottery"
        description={label}
        actions={<StatusBadge tone="amber">Not conducted</StatusBadge>}
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-slate-600">
            {formatNumber(eligible)} women are eligible today
            {eligible < target ? `, fewer than the target of ${formatNumber(target)}.` : ` for ${formatNumber(target)} places.`}
          </p>
          <Link to={`/lottery?year=${year}&month=${month}`} className="btn-primary shrink-0">
            <Dices className="h-4 w-4" aria-hidden="true" />
            Conduct lottery
          </Link>
        </div>
      </Card>
    );
  }

  return (
    <Card
      title="This month's lottery"
      description={`${label} · conducted ${formatDate(draw.conducted_at)}`}
      actions={<StatusBadge tone="green">Completed</StatusBadge>}
    >
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Figure label="Eligible on lottery date" value={formatNumber(draw.eligible_total)} />
        <Figure label="Selected" value={`${formatNumber(draw.total_selected)} / ${formatNumber(draw.target_count)}`} />
        <Figure label="Pending collection" value={formatNumber(draw.pending_collections)} />
        <Figure label="Collected" value={formatNumber(draw.completed_collections)} />
      </div>
      <ul className="mt-4 grid gap-1 text-sm text-slate-600 sm:grid-cols-3">
        {[1, 2, 3].map((p) => (
          <li key={p} className="flex justify-between gap-2 rounded-md bg-slate-50 px-3 py-1.5">
            <span>{PRIORITY_CATEGORY[p]}</span>
            <span className="font-semibold tabular-nums text-slate-900">{formatNumber(draw[`selected_priority_${p}`])}</span>
          </li>
        ))}
      </ul>
      {draw.shortfall > 0 && <p className="mt-3 text-xs text-amber-700">Shortfall of {formatNumber(draw.shortfall)}</p>}
      <div className="mt-4 flex justify-end">
        <Link to={`/lottery/draws/${draw.id}`} className="btn-secondary">
          <Eye className="h-4 w-4" aria-hidden="true" />
          View results
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </Card>
  );
}
