import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Download, Loader2, Search, Ticket, X } from 'lucide-react';
import toast from 'react-hot-toast';
import Card from '../common/Card';
import EmptyState from '../common/EmptyState';
import ErrorState from '../common/ErrorState';
import StatusBadge from '../common/StatusBadge';
import { fetchAllSelections, listSelections } from '../../services/lotteryService';
import { downloadLotteryWorkbook } from '../../utils/excel';
import { COLLECTION_STATUS, LOTTERY_RESULTS_PAGE_SIZE, PRIORITY_CATEGORY } from '../../utils/constants';
import { formatDate, formatNumber } from '../../utils/formatters';

function CollectionBadge({ status }) {
  const meta = COLLECTION_STATUS[status] ?? { label: status, tone: 'slate' };
  return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>;
}

/** Searchable, filterable, paginated list of one lottery's selected women, with Excel export. */
export default function LotteryResults({ draw }) {
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [priority, setPriority] = useState('');
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ rows: [], total: 0, loading: true, error: null });
  const [exporting, setExporting] = useState(false);
  const requestRef = useRef(0);

  // Debounce typing; only a changed search term resets to page 1.
  useEffect(() => {
    const term = searchInput.trim();
    if (term === search) return undefined;
    const timer = setTimeout(() => {
      setSearch(term);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput, search]);

  const load = useCallback(async () => {
    const id = ++requestRef.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const result = await listSelections({ drawId: draw.id, search, priority, page });
      if (id === requestRef.current) setState({ ...result, loading: false, error: null });
    } catch (error) {
      if (id === requestRef.current) setState({ rows: [], total: 0, loading: false, error: error.message });
    }
  }, [draw.id, search, priority, page]);

  useEffect(() => {
    load();
  }, [load]);

  const exportExcel = async () => {
    setExporting(true);
    try {
      const all = await fetchAllSelections(draw.id);
      await downloadLotteryWorkbook(draw, all);
      toast.success(`Exported ${formatNumber(all.length)} selected women`);
    } catch (error) {
      toast.error(error.message || 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  const { rows, total, loading, error } = state;
  const filtered = Boolean(search || priority);
  const totalPages = Math.max(1, Math.ceil(total / LOTTERY_RESULTS_PAGE_SIZE));
  const first = total === 0 ? 0 : (page - 1) * LOTTERY_RESULTS_PAGE_SIZE + 1;
  const last = Math.min(total, page * LOTTERY_RESULTS_PAGE_SIZE);

  return (
    <Card
      title="Selected women"
      description="Name and age as recorded on the lottery date. No Aadhaar details are shown or exported."
      bodyClassName=""
      actions={
        <button type="button" className="btn-secondary shrink-0" onClick={exportExcel} disabled={exporting || draw.total_selected === 0}>
          {exporting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
          Export Excel
        </button>
      }
    >
      <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by beneficiary ID or name"
            className="input pl-9"
            aria-label="Search selected women by beneficiary ID or name"
          />
        </div>
        <select
          className="input sm:w-64"
          value={priority}
          onChange={(e) => {
            setPriority(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by priority category"
        >
          <option value="">All priority categories</option>
          {Object.entries(PRIORITY_CATEGORY).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
        {filtered && (
          <button
            type="button"
            className="btn-ghost px-2 text-xs"
            onClick={() => {
              setSearchInput('');
              setSearch('');
              setPriority('');
              setPage(1);
            }}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Clear
          </button>
        )}
      </div>

      {error ? (
        <ErrorState compact title="Could not load the results" message={error} onRetry={load} />
      ) : !loading && rows.length === 0 ? (
        <EmptyState
          compact
          icon={filtered ? Search : Ticket}
          title={filtered ? 'No matching women' : 'No women were selected'}
          description={filtered ? 'Try a different search or category.' : 'Nobody was eligible on the lottery date.'}
        />
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">No.</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Beneficiary ID</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Name</th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">Age</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Priority category</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Selected on</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Ration collection</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading
                  ? Array.from({ length: 6 }).map((_, r) => (
                      <tr key={r}>
                        {Array.from({ length: 7 }).map((__, c) => (
                          <td key={c} className="px-4 py-3.5"><div className="h-4 w-full max-w-[110px] animate-pulse rounded bg-slate-100" /></td>
                        ))}
                      </tr>
                    ))
                  : rows.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50/60" data-testid="lottery-result-row">
                        <td className="px-4 py-3 text-right tabular-nums text-slate-500">{row.selection_order}</td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-600">{row.beneficiary_code}</td>
                        <td className="max-w-[240px] truncate px-4 py-3 font-medium text-slate-900">
                          <Link to={`/beneficiaries/${row.beneficiary_id}`} className="hover:text-brand-700 hover:underline">{row.full_name_snapshot}</Link>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-slate-700">{row.age_at_draw}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-700">{PRIORITY_CATEGORY[row.priority_category]}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatDate(row.selected_at)}</td>
                        <td className="px-4 py-3"><CollectionBadge status={row.collection_status} /></td>
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>

          <ul className="divide-y divide-slate-100 md:hidden">
            {loading
              ? Array.from({ length: 4 }).map((_, i) => (
                  <li key={i} className="space-y-2 p-4">
                    <div className="h-4 w-1/2 animate-pulse rounded bg-slate-100" />
                    <div className="h-3 w-3/4 animate-pulse rounded bg-slate-100" />
                  </li>
                ))
              : rows.map((row) => (
                  <li key={row.id} className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-900">
                          <span className="mr-1 text-slate-400">{row.selection_order}.</span>
                          {row.full_name_snapshot}
                        </p>
                        <p className="font-mono text-xs text-slate-500">{row.beneficiary_code}</p>
                      </div>
                      <CollectionBadge status={row.collection_status} />
                    </div>
                    <p className="mt-2 text-xs text-slate-600">
                      {row.age_at_draw} yrs · {PRIORITY_CATEGORY[row.priority_category]}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-400">Selected {formatDate(row.selected_at)}</p>
                  </li>
                ))}
          </ul>

          <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm sm:flex-row">
            <p className="text-slate-500" aria-live="polite">
              {loading ? 'Loading…' : `Showing ${formatNumber(first)}–${formatNumber(last)} of ${formatNumber(total)}`}
            </p>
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
    </Card>
  );
}
