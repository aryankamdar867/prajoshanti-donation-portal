import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Eye, Pencil, Search, SlidersHorizontal, UserPlus, Users, X } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import EmptyState from '../../components/common/EmptyState';
import ErrorState from '../../components/common/ErrorState';
import StatusBadge from '../../components/common/StatusBadge';
import { useBeneficiaryList } from '../../hooks/useBeneficiaryList';
import { ageFromDob } from '../../utils/beneficiary';
import { formatDate, formatNumber } from '../../utils/formatters';
import {
  BENEFICIARY_PAGE_SIZE,
  HUSBAND_STATUS_LABELS,
  HUSBAND_STATUS_OPTIONS,
  REGISTRATION_STATUS,
} from '../../utils/constants';

const FILTER_KEYS = ['q', 'disability', 'husband', 'status', 'from', 'to'];

function statusBadge(status) {
  const meta = REGISTRATION_STATUS[status] ?? { label: status, tone: 'slate' };
  return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>;
}

function SkeletonRows() {
  return Array.from({ length: 6 }).map((_, row) => (
    <tr key={row}>
      {Array.from({ length: 9 }).map((__, cell) => (
        <td key={cell} className="px-4 py-3.5">
          <div className="h-4 w-full max-w-[110px] animate-pulse rounded bg-slate-100" />
        </td>
      ))}
    </tr>
  ));
}

export default function BeneficiariesListPage() {
  const [params, setParams] = useSearchParams();
  const [searchInput, setSearchInput] = useState(params.get('q') ?? '');
  const [filtersOpen, setFiltersOpen] = useState(false);

  const page = Math.max(1, Number(params.get('page')) || 1);
  const query = {
    search: params.get('q') ?? '',
    disability: params.get('disability') ?? '',
    husbandStatus: params.get('husband') ?? '',
    status: params.get('status') ?? '',
    dateFrom: params.get('from') ?? '',
    dateTo: params.get('to') ?? '',
    page,
    pageSize: BENEFICIARY_PAGE_SIZE,
  };
  const { rows, total, loading, error, reload } = useBeneficiaryList(query);

  const update = (changes, { resetPage = true } = {}) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (resetPage) next.delete('page');
    setParams(next, { replace: true });
  };

  // Debounce typing in the search box.
  useEffect(() => {
    const current = params.get('q') ?? '';
    if (searchInput.trim() === current) return undefined;
    const timer = setTimeout(() => update({ q: searchInput.trim() }), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  const activeFilters = FILTER_KEYS.filter((key) => key !== 'q' && params.get(key)).length;
  const hasAnyFilter = FILTER_KEYS.some((key) => params.get(key));
  const totalPages = Math.max(1, Math.ceil(total / BENEFICIARY_PAGE_SIZE));
  const firstRow = total === 0 ? 0 : (page - 1) * BENEFICIARY_PAGE_SIZE + 1;
  const lastRow = Math.min(total, page * BENEFICIARY_PAGE_SIZE);

  const clearAll = () => {
    setSearchInput('');
    setParams(new URLSearchParams(), { replace: true });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="All Beneficiaries"
        description="Search, view and manage registered women."
        actions={
          <Link to="/beneficiaries/register" className="btn-primary">
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            Register beneficiary
          </Link>
        }
      />

      <div className="card p-4">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search by beneficiary ID or name"
              className="input pl-9"
              aria-label="Search by beneficiary ID or name"
            />
          </div>
          <button
            type="button"
            className="btn-secondary sm:hidden"
            onClick={() => setFiltersOpen((open) => !open)}
            aria-expanded={filtersOpen}
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            Filters{activeFilters > 0 && ` (${activeFilters})`}
          </button>
        </div>

        <div className={`${filtersOpen ? 'grid' : 'hidden'} mt-3 gap-3 sm:grid sm:grid-cols-2 lg:grid-cols-5`}>
          <div>
            <label htmlFor="filter-disability" className="label text-xs">Disability</label>
            <select id="filter-disability" className="input" value={query.disability} onChange={(e) => update({ disability: e.target.value })}>
              <option value="">All</option>
              <option value="yes">With disability</option>
              <option value="no">Without disability</option>
            </select>
          </div>
          <div>
            <label htmlFor="filter-husband" className="label text-xs">Husband status</label>
            <select id="filter-husband" className="input" value={query.husbandStatus} onChange={(e) => update({ husband: e.target.value })}>
              <option value="">All</option>
              {HUSBAND_STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
              <option value="deserted">Deserted (older records)</option>
            </select>
          </div>
          <div>
            <label htmlFor="filter-status" className="label text-xs">Registration status</label>
            <select id="filter-status" className="input" value={query.status} onChange={(e) => update({ status: e.target.value })}>
              <option value="">All</option>
              {Object.entries(REGISTRATION_STATUS).map(([value, meta]) => (
                <option key={value} value={value}>{meta.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="filter-from" className="label text-xs">Registered from</label>
            <input id="filter-from" type="date" className="input" value={query.dateFrom} max={query.dateTo || undefined} onChange={(e) => update({ from: e.target.value })} />
          </div>
          <div>
            <label htmlFor="filter-to" className="label text-xs">Registered to</label>
            <input id="filter-to" type="date" className="input" value={query.dateTo} min={query.dateFrom || undefined} onChange={(e) => update({ to: e.target.value })} />
          </div>
        </div>

        {hasAnyFilter && (
          <div className="mt-3 flex justify-end">
            <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={clearAll}>
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Clear search and filters
            </button>
          </div>
        )}
      </div>

      <div className="card overflow-hidden">
        {error ? (
          <ErrorState title="Could not load beneficiaries" message={error} onRetry={reload} />
        ) : !loading && rows.length === 0 ? (
          hasAnyFilter ? (
            <EmptyState icon={Search} title="No matching beneficiaries" description="Try a different search term or clear the filters." action={<button type="button" className="btn-secondary" onClick={clearAll}>Clear filters</button>} />
          ) : (
            <EmptyState
              icon={Users}
              title="No beneficiaries registered yet"
              description="Registered women will appear here."
              action={
                <Link to="/beneficiaries/register" className="btn-primary">
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  Register the first beneficiary
                </Link>
              }
            />
          )
        ) : (
          <>
            {/* Desktop / tablet table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-medium">Beneficiary ID</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Name</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">Age</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">Household</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Disability</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Husband status</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Registered</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
                    <th scope="col" className="px-4 py-2.5"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <SkeletonRows />
                  ) : (
                    rows.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50/60">
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-600">{row.beneficiary_code}</td>
                        <td className="max-w-[220px] truncate px-4 py-3 font-medium text-slate-900">
                          <Link to={`/beneficiaries/${row.id}`} className="hover:text-brand-700 hover:underline">{row.full_name}</Link>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">{ageFromDob(row.date_of_birth) ?? '—'}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">{row.household_members_count}</td>
                        <td className="px-4 py-3">{row.has_disability ? <StatusBadge tone="blue">Yes</StatusBadge> : <span className="text-slate-500">No</span>}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-700">{HUSBAND_STATUS_LABELS[row.husband_status] ?? row.husband_status}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatDate(row.registration_date)}</td>
                        <td className="px-4 py-3">{statusBadge(row.registration_status)}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <Link to={`/beneficiaries/${row.id}`} className="inline-flex rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-brand-700" aria-label={`View ${row.full_name}`} title="View profile">
                            <Eye className="h-4 w-4" />
                          </Link>
                          <Link to={`/beneficiaries/${row.id}/edit`} className="inline-flex rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-brand-700" aria-label={`Edit ${row.full_name}`} title="Edit">
                            <Pencil className="h-4 w-4" />
                          </Link>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <ul className="divide-y divide-slate-100 md:hidden">
              {loading
                ? Array.from({ length: 5 }).map((_, i) => (
                    <li key={i} className="space-y-2 p-4">
                      <div className="h-4 w-1/2 animate-pulse rounded bg-slate-100" />
                      <div className="h-3 w-3/4 animate-pulse rounded bg-slate-100" />
                    </li>
                  ))
                : rows.map((row) => (
                    <li key={row.id}>
                      <Link to={`/beneficiaries/${row.id}`} className="block p-4 hover:bg-slate-50">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-900">{row.full_name}</p>
                            <p className="font-mono text-xs text-slate-500">{row.beneficiary_code}</p>
                          </div>
                          {statusBadge(row.registration_status)}
                        </div>
                        <p className="mt-2 text-xs text-slate-600">
                          {ageFromDob(row.date_of_birth) ?? '—'} yrs · Household {row.household_members_count} ·{' '}
                          {HUSBAND_STATUS_LABELS[row.husband_status] ?? row.husband_status}
                          {row.has_disability && ' · Disability'}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-400">Registered {formatDate(row.registration_date)}</p>
                      </Link>
                    </li>
                  ))}
            </ul>

            <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm sm:flex-row">
              <p className="text-slate-500" aria-live="polite">
                {loading ? 'Loading…' : `Showing ${formatNumber(firstRow)}–${formatNumber(lastRow)} of ${formatNumber(total)}`}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="btn-secondary px-3"
                  disabled={loading || page <= 1}
                  onClick={() => update({ page: page - 1 > 1 ? String(page - 1) : '' }, { resetPage: false })}
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  Previous
                </button>
                <span className="px-1 text-slate-600">
                  Page {page} of {totalPages}
                </span>
                <button
                  type="button"
                  className="btn-secondary px-3"
                  disabled={loading || page >= totalPages}
                  onClick={() => update({ page: String(page + 1) }, { resetPage: false })}
                >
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
