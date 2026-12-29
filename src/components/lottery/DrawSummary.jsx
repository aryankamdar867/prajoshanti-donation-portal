import { CheckCircle2, Clock, ShieldCheck, Ticket, AlertTriangle } from 'lucide-react';
import Card from '../common/Card';
import PriorityBreakdown from './PriorityBreakdown';
import { formatDate, formatNumber, monthYearLabel } from '../../utils/formatters';

function Figure({ icon: Icon, label, value, hint }) {
  return (
    <div className="rounded-lg border border-slate-200 p-4">
      <p className="flex items-center gap-2 text-xs font-medium text-slate-500">
        <Icon className="h-4 w-4 text-brand-700" aria-hidden="true" />
        {label}
      </p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

/** Summary of a conducted lottery (figures are the snapshot taken on the lottery date). */
export default function DrawSummary({ draw }) {
  const conductedAt = draw.conducted_at
    ? new Date(draw.conducted_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
    : '—';
  return (
    <Card
      title={`${monthYearLabel(draw.draw_month, draw.draw_year)} lottery`}
      description={`Conducted ${conductedAt} by ${draw.conducted_by_email ?? 'the administrator'} · results are final`}
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Figure icon={Ticket} label="Selected" value={`${formatNumber(draw.total_selected)} / ${formatNumber(draw.target_count)}`} />
        <Figure icon={ShieldCheck} label="Eligible on lottery date" value={formatNumber(draw.eligible_total)} hint={formatDate(draw.lottery_date)} />
        <Figure icon={Clock} label="Pending collection" value={formatNumber(draw.pending_collections)} />
        <Figure icon={CheckCircle2} label="Collected" value={formatNumber(draw.completed_collections)} />
      </div>

      {draw.shortfall > 0 && (
        <p className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="status">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          Shortfall of {formatNumber(draw.shortfall)}: only {formatNumber(draw.eligible_total)} women were eligible, so all of them were selected.
        </p>
      )}

      <div className="mt-5">
        <PriorityBreakdown
          eligible={{ 1: draw.eligible_priority_1, 2: draw.eligible_priority_2, 3: draw.eligible_priority_3 }}
          selected={{ 1: draw.selected_priority_1, 2: draw.selected_priority_2, 3: draw.selected_priority_3 }}
          selectedLabel="Selected"
          target={draw.target_count}
        />
      </div>

      <p className="mt-4 break-all text-xs text-slate-400">
        Policy {draw.policy_version ?? '—'} · Results checksum {draw.results_sha256 ?? '—'}
      </p>
    </Card>
  );
}
