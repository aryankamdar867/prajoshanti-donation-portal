import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Loader2 } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import EmptyState from '../../components/common/EmptyState';
import ErrorState from '../../components/common/ErrorState';
import DrawSummary from '../../components/lottery/DrawSummary';
import LotteryResults from '../../components/lottery/LotteryResults';
import { getDraw } from '../../services/lotteryService';
import { monthYearLabel } from '../../utils/formatters';

/** Read-only results of one past (or current) lottery. */
export default function LotteryDrawPage() {
  const { id } = useParams();
  const [state, setState] = useState({ draw: null, loading: true, error: null });

  const load = useCallback(async () => {
    setState({ draw: null, loading: true, error: null });
    try {
      setState({ draw: await getDraw(id), loading: false, error: null });
    } catch (error) {
      setState({ draw: null, loading: false, error: error.message });
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const back = (
    <Link to="/lottery/history" className="btn-secondary">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      Lottery history
    </Link>
  );

  if (state.loading) {
    return (
      <div className="card flex items-center justify-center gap-2 p-12 text-sm text-slate-500" role="status">
        <Loader2 className="h-5 w-5 animate-spin text-brand-700" aria-hidden="true" />
        Loading lottery…
      </div>
    );
  }
  if (state.error) {
    return (
      <div className="card">
        <ErrorState title="Could not load this lottery" message={state.error} onRetry={load} />
      </div>
    );
  }
  if (!state.draw) {
    return <div className="card"><EmptyState title="Lottery not found" action={back} /></div>;
  }

  const { draw } = state;
  return (
    <div className="space-y-6">
      <PageHeader title={`${monthYearLabel(draw.draw_month, draw.draw_year)} lottery results`} description="Final results. They cannot be edited or rerun." actions={back} />
      <DrawSummary draw={draw} />
      <LotteryResults draw={draw} />
    </div>
  );
}
