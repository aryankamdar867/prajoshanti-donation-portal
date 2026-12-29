import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Download, Eye, History, Loader2, Ticket } from 'lucide-react';
import toast from 'react-hot-toast';
import PageHeader from '../../components/common/PageHeader';
import EmptyState from '../../components/common/EmptyState';
import ErrorState from '../../components/common/ErrorState';
import { fetchAllSelections, listDraws } from '../../services/lotteryService';
import { downloadLotteryWorkbook } from '../../utils/excel';
import { formatDate, formatNumber, monthYearLabel } from '../../utils/formatters';

const PAGE_SIZE = 12;

function Breakdown({ draw }) {
  return (
    <span className="tabular-nums">
      P1 {formatNumber(draw.selected_priority_1)} · P2 {formatNumber(draw.selected_priority_2)} · P3 {formatNumber(draw.selected_priority_3)}
    </span>
  );
}

export default function LotteryHistoryPage() {
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ rows: [], total: 0, loading: true, error: null });
  const [exportingId, setExportingId] = useState(null);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestRef.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const result = await listDraws({ page, pageSize: PAGE_SIZE });
      if (id === requestRef.current) setState({ ...result, loading: false, error: null });
    } catch (error) {
      if (id === requestRef.current) setState({ rows: [], total: 0, loading: false, error: error.message });
    }
  }, [page]);

  useEffect(() => {
    load();
  }, [load]);

  const exportDraw = async (draw) => {
    setExportingId(draw.id);
    try {
      await downloadLotteryWorkbook(draw, await fetchAllSelections(draw.id));
    } catch (error) {
      toast.error(error.message || 'Export failed');
    } finally {
      setExportingId(null);
    }
  };

  const { rows, total, loading, error } = state;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const exportButton = (draw) => (
    <button
      type="button"
      className="inline-flex rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-brand-700 disabled:opacity-50"
      onClick={() => exportDraw(draw)}
      disabled={exportingId === draw.id || draw.total_selected === 0}
      aria-label={`Export ${monthYearLabel(draw.draw_month, draw.draw_year)} results to Excel`}
      title="Export to Excel"
    >
      {exportingId === draw.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
    </button>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Lottery History"
        description="Every monthly lottery, as recorded on the day it was conducted."
        actions={
          <Link to="/lottery" className="btn-primary">
            <Ticket className="h-4 w-4" aria-hidden="true" />
            Lottery management
          </Link>
        }
      />

      <div className="card overflow-hidden">
        {error ? (
          <ErrorState title="Could not load the lottery history" message={error} onRetry={load} />
        ) : !loading && rows.length === 0 ? (
          <EmptyState icon={History} title="No lotteries yet" description="Conducted monthly lotteries will be listed here." />
        ) : (
          <>
            <div className="hidden overflow-x-auto lg:block">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-medium">Month</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Conducted</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">By</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">Eligible</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">Selected</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">By priority</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">Pending</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">Collected</th>
                    <th scope="col" className="px-4 py-2.5"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading
                    ? Array.from({ length: 4 }).map((_, r) => (
                        <tr key={r}>
                          {Array.from({ length: 9 }).map((__, c) => (
                            <td key={c} className="px-4 py-3.5"><div className="h-4 w-full max-w-[90px] animate-pulse rounded bg-slate-100" /></td>
                          ))}
                        </tr>
                      ))
                    : rows.map((draw) => (
                        <tr key={draw.id} className="hover:bg-slate-50/60" data-testid="lottery-history-row">
                          <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                            <Link to={`/lottery/draws/${draw.id}`} className="hover:text-brand-700 hover:underline">
                              {monthYearLabel(draw.draw_month, draw.draw_year)}
                            </Link>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatDate(draw.conducted_at)}</td>
                          <td className="max-w-[200px] truncate px-4 py-3 text-slate-600">{draw.conducted_by_email ?? '—'}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-slate-700">{formatNumber(draw.eligible_total)}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-900">
                            {formatNumber(draw.total_selected)}
                            <span className="text-slate-400"> / {formatNumber(draw.target_count)}</span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-slate-600"><Breakdown draw={draw} /></td>
                          <td className="px-4 py-3 text-right tabular-nums text-slate-700">{formatNumber(draw.pending_collections)}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-slate-700">{formatNumber(draw.completed_collections)}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <Link to={`/lottery/draws/${draw.id}`} className="inline-flex rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-brand-700" aria-label={`View ${monthYearLabel(draw.draw_month, draw.draw_year)} results`} title="View results">
                              <Eye className="h-4 w-4" />
                            </Link>
                            {exportButton(draw)}
                          </td>
                        </tr>
                      ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-slate-100 lg:hidden">
              {loading
                ? Array.from({ length: 3 }).map((_, i) => (
                    <li key={i} className="space-y-2 p-4">
                      <div className="h-4 w-1/2 animate-pulse rounded bg-slate-100" />
                      <div className="h-3 w-3/4 animate-pulse rounded bg-slate-100" />
                    </li>
                  ))
                : rows.map((draw) => (
                    <li key={draw.id} className="flex items-start justify-between gap-3 p-4">
                      <Link to={`/lottery/draws/${draw.id}`} className="min-w-0 flex-1">
                        <p className="font-medium text-slate-900">{monthYearLabel(draw.draw_month, draw.draw_year)}</p>
                        <p className="mt-1 text-xs text-slate-600">
                          {formatNumber(draw.total_selected)} of {formatNumber(draw.target_count)} selected · {formatNumber(draw.eligible_total)} eligible
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500"><Breakdown draw={draw} /></p>
                        <p className="mt-0.5 text-xs text-slate-400">
                          {formatDate(draw.conducted_at)} · {formatNumber(draw.pending_collections)} pending · {formatNumber(draw.completed_collections)} collected
                        </p>
                      </Link>
                      {exportButton(draw)}
                    </li>
                  ))}
            </ul>

            <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm sm:flex-row">
              <p className="text-slate-500">{loading ? 'Loading…' : `${formatNumber(total)} lotteries`}</p>
              <div className="flex items-center gap-2">
                <button type="button" className="btn-secondary px-3" disabled={loading || page <= 1} onClick={() => setPage((p) => p - 1)}>
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  Previous
                </button>
                <span className="px-1 text-slate-600">Page {page} of {totalPages}</span>
                <button type="button" className="btn-secondary px-3" disabled={loading || page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                  Next
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
