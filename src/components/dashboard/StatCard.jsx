export default function StatCard({ label, value, icon: Icon, hint, loading }) {
  return (
    <div className="card flex flex-col gap-3 p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
          <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
        </span>
      </div>
      {loading ? (
        <div className="h-8 w-20 animate-pulse rounded bg-slate-100" aria-label="Loading" />
      ) : (
        <p className="text-2xl font-semibold tabular-nums text-slate-900 sm:text-3xl">{value}</p>
      )}
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
