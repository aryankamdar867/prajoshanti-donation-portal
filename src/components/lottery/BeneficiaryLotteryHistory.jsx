import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ticket } from 'lucide-react';
import Card from '../common/Card';
import EmptyState from '../common/EmptyState';
import ErrorState from '../common/ErrorState';
import StatusBadge from '../common/StatusBadge';
import { listSelectionsForBeneficiary } from '../../services/lotteryService';
import { COLLECTION_STATUS, PRIORITY_CATEGORY } from '../../utils/constants';
import { formatDate, monthYearLabel } from '../../utils/formatters';

/** Lotteries in which this beneficiary was selected (profile page). */
export default function BeneficiaryLotteryHistory({ beneficiaryId }) {
  const [state, setState] = useState({ rows: [], loading: true, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ rows: [], loading: true, error: null });
    listSelectionsForBeneficiary(beneficiaryId)
      .then((rows) => !cancelled && setState({ rows, loading: false, error: null }))
      .catch((error) => !cancelled && setState({ rows: [], loading: false, error: error.message }));
    return () => {
      cancelled = true;
    };
  }, [beneficiaryId, attempt]);

  let body;
  if (state.loading) body = <div className="h-16 animate-pulse rounded bg-slate-100" aria-label="Loading" />;
  else if (state.error) body = <ErrorState compact title="Could not load lottery history" message={state.error} onRetry={() => setAttempt((a) => a + 1)} />;
  else if (state.rows.length === 0) body = <EmptyState compact icon={Ticket} title="Not selected yet" description="Monthly lottery selections will appear here." />;
  else {
    body = (
      <ul className="divide-y divide-slate-100">
        {state.rows.map((row) => {
          const status = COLLECTION_STATUS[row.collection_status] ?? { label: row.collection_status, tone: 'slate' };
          return (
            <li key={row.id} className="flex items-start justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <Link to={`/lottery/draws/${row.lottery_draw_id}`} className="text-sm font-medium text-slate-900 hover:text-brand-700 hover:underline">
                  {monthYearLabel(row.lottery_draws?.draw_month, row.lottery_draws?.draw_year)}
                </Link>
                <p className="text-xs text-slate-500">
                  {PRIORITY_CATEGORY[row.priority_category]} · selected {formatDate(row.selected_at)}
                </p>
              </div>
              <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <Card title="Lottery history" description="Monthly lotteries she was selected in">
      {body}
    </Card>
  );
}
