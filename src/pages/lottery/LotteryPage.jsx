import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Dices, History, Info, Loader2, RefreshCw, ShieldCheck, Target, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import PageHeader from '../../components/common/PageHeader';
import Card from '../../components/common/Card';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import ErrorState from '../../components/common/ErrorState';
import PriorityBreakdown from '../../components/lottery/PriorityBreakdown';
import DrawSummary from '../../components/lottery/DrawSummary';
import LotteryResults from '../../components/lottery/LotteryResults';
import { conductLottery, getLotteryOverview, LotteryAlreadyConductedError } from '../../services/lotteryService';
import { newSubmissionId } from '../../services/beneficiaryService';
import { addMonths, currentIstMonth, MONTH_NAMES, yearOptions } from '../../utils/lottery';
import { formatDate, formatNumber, monthYearLabel } from '../../utils/formatters';

function Stat({ icon: Icon, label, value, hint }) {
  return (
    <div className="card flex flex-col gap-2 p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
          <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
        </span>
      </div>
      <p className="text-2xl font-semibold tabular-nums text-slate-900 sm:text-3xl">{value}</p>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

function parseMonth(params) {
  const fallback = currentIstMonth();
  const year = Number(params.get('year'));
  const month = Number(params.get('month'));
  if (Number.isInteger(year) && year >= 2020 && Number.isInteger(month) && month >= 1 && month <= 12) return { year, month };
  return fallback;
}

export default function LotteryPage() {
  const [params, setParams] = useSearchParams();
  const { year, month } = parseMonth(params);
  const [state, setState] = useState({ overview: null, loading: true, error: null });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [conducting, setConducting] = useState(false);
  // One id per attempt at a month: a retry after a network error reuses it,
  // so the server returns the same lottery instead of running a second one.
  const requestIdRef = useRef(newSubmissionId());
  const loadRef = useRef(0);

  const load = useCallback(async () => {
    const id = ++loadRef.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const overview = await getLotteryOverview(year, month);
      if (id === loadRef.current) setState({ overview, loading: false, error: null });
    } catch (error) {
      if (id === loadRef.current) setState({ overview: null, loading: false, error: error.message });
    }
  }, [year, month]);

  useEffect(() => {
    requestIdRef.current = newSubmissionId();
    load();
  }, [load]);

  const selectMonth = (next) => setParams({ year: String(next.year), month: String(next.month) }, { replace: true });

  const conduct = async () => {
    if (conducting) return;
    setConducting(true);
    try {
      const result = await conductLottery(year, month, requestIdRef.current);
      setConfirmOpen(false);
      setAcknowledged(false);
      requestIdRef.current = newSubmissionId();
      toast.success(
        result.replayed
          ? 'This lottery had already been completed. Showing its results.'
          : `Lottery conducted: ${formatNumber(result.total_selected)} women selected`,
        { duration: 6000 },
      );
      await load();
    } catch (error) {
      setConfirmOpen(false);
      setAcknowledged(false);
      toast.error(error.message || 'The lottery could not be conducted.', { duration: 8000 });
      if (error instanceof LotteryAlreadyConductedError) await load();
    } finally {
      setConducting(false);
    }
  };

  const { overview, loading, error } = state;
  const draw = overview?.draw ?? null;
  const target = overview?.target ?? 200;
  const eligibleTotal = overview?.eligible?.total ?? 0;
  const expected = overview?.expected;
  const current = currentIstMonth();
  const label = monthYearLabel(month, year);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Lottery Management"
        description="Select up to 200 women each month: Priority 1 first, then Priority 2, then Priority 3."
        actions={
          <>
            <button type="button" className="btn-secondary" onClick={load} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh
            </button>
            <Link to="/lottery/history" className="btn-secondary">
              <History className="h-4 w-4" aria-hidden="true" />
              Lottery history
            </Link>
          </>
        }
      />

      <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-end">
        <div className="grid flex-1 grid-cols-2 gap-3 sm:max-w-md">
          <div>
            <label htmlFor="lottery-month" className="label text-xs">Month</label>
            <select id="lottery-month" className="input" value={month} onChange={(e) => selectMonth({ year, month: Number(e.target.value) })}>
              {MONTH_NAMES.map((name, i) => (
                <option key={name} value={i + 1}>{name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="lottery-year" className="label text-xs">Year</label>
            <select id="lottery-year" className="input" value={year} onChange={(e) => selectMonth({ year: Number(e.target.value), month })}>
              {[...new Set([...yearOptions(), year])].sort((a, b) => b - a).map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-ghost text-xs" onClick={() => selectMonth(current)}>This month</button>
          <button type="button" className="btn-ghost text-xs" onClick={() => selectMonth(addMonths(current, 1))}>Next month</button>
        </div>
      </div>

      {error ? (
        <div className="card">
          <ErrorState title="Could not load the lottery" message={error} onRetry={load} />
        </div>
      ) : loading && !overview ? (
        <div className="card flex items-center justify-center gap-2 p-12 text-sm text-slate-500" role="status">
          <Loader2 className="h-5 w-5 animate-spin text-brand-700" aria-hidden="true" />
          Loading lottery for {label}…
        </div>
      ) : draw ? (
        <>
          <DrawSummary draw={draw} />
          <LotteryResults key={draw.id} draw={draw} />
        </>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat icon={Users} label="Total registered" value={formatNumber(overview?.total_registered)} hint="Excludes archived records" />
            <Stat icon={ShieldCheck} label="Eligible women" value={formatNumber(eligibleTotal)} hint={`Active, in a priority category, as of ${formatDate(overview?.preview_date)}`} />
            <Stat icon={Target} label="Monthly target" value={formatNumber(target)} hint="Unique women per month" />
            <Stat icon={Dices} label="Expected selection" value={formatNumber(expected?.total)} hint={expected?.shortfall > 0 ? `Shortfall of ${formatNumber(expected.shortfall)}` : 'Target can be met'} />
          </div>

          {eligibleTotal === 0 ? (
            <p className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              No women are eligible right now. Only active beneficiaries in a priority category can be selected. The lottery
              cannot be conducted until at least one woman is eligible.
            </p>
          ) : eligibleTotal < target ? (
            <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              Only {formatNumber(eligibleTotal)} women are eligible, fewer than the target of {formatNumber(target)}. All of them will
              be selected and the shortfall of {formatNumber(target - eligibleTotal)} will be recorded. Women who become eligible later
              this month cannot be added, because a lottery cannot be rerun.
            </p>
          ) : null}

          <Card
            title={`Expected breakdown · ${label}`}
            description="Calculated from today's data. The lottery itself re-checks eligibility on the server when it runs."
          >
            <PriorityBreakdown eligible={overview?.eligible} selected={expected} target={target} showPolicy />
            <p className="mt-4 flex items-start gap-2 text-xs text-slate-500">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              A woman who meets several conditions is counted only in her highest priority. Previous winners stay eligible.
              Policy {overview?.policy?.version} — provisional, pending organisational approval.
            </p>
          </Card>

          <div className="card flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm">
              <p className="font-medium text-slate-900">Conduct the {label} lottery</p>
              <p className="text-slate-500">
                {overview?.month_allowed
                  ? 'Random selection happens securely on the server. Results are final and cannot be rerun or replaced.'
                  : 'Lotteries can only be conducted for the current month or the next month. No lottery was conducted for this month.'}
              </p>
            </div>
            <button
              type="button"
              className="btn-primary shrink-0"
              disabled={!overview?.can_conduct || eligibleTotal === 0 || loading}
              onClick={() => setConfirmOpen(true)}
            >
              <Dices className="h-4 w-4" aria-hidden="true" />
              Conduct lottery
            </button>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title={`Conduct the ${label} lottery?`}
        confirmLabel={conducting ? 'Conducting…' : 'Conduct lottery'}
        onConfirm={conduct}
        onCancel={() => {
          if (!conducting) {
            setConfirmOpen(false);
            setAcknowledged(false);
          }
        }}
        busy={conducting}
        confirmDisabled={!acknowledged}
      >
        <div className="space-y-3">
          <p>
            {formatNumber(eligibleTotal)} women are eligible. The server will randomly select{' '}
            <strong>{formatNumber(expected?.total)}</strong>: {formatNumber(expected?.[1])} from Priority 1,{' '}
            {formatNumber(expected?.[2])} from Priority 2 and {formatNumber(expected?.[3])} from Priority 3.
          </p>
          {expected?.shortfall > 0 && (
            <p className="rounded-md bg-amber-50 p-2 text-amber-900">Shortfall of {formatNumber(expected.shortfall)} against the target of {formatNumber(target)}.</p>
          )}
          <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 p-3 text-slate-800">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
              disabled={conducting}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-brand-700 focus:ring-brand-600"
            />
            <span>I understand the results are final. This month&apos;s lottery cannot be rerun, replaced or edited.</span>
          </label>
        </div>
      </ConfirmDialog>
    </div>
  );
}
