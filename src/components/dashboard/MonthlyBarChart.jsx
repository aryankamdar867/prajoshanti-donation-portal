import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3 } from 'lucide-react';
import Card from '../common/Card';
import EmptyState from '../common/EmptyState';
import ErrorState from '../common/ErrorState';
import { formatMonthLong, formatMonthShort, formatNumber } from '../../utils/formatters';

const BAR_COLOR = '#2b6847'; // brand-600
const GRID_COLOR = '#f1f5f9'; // slate-100
const AXIS_TEXT = '#64748b'; // slate-500

function ChartTooltip({ active, payload, unitLabel }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
      <p className="font-medium text-slate-900">{formatMonthLong(point.month)}</p>
      <p className="mt-0.5 text-slate-600">
        <span className="font-semibold tabular-nums text-slate-900">{formatNumber(point.total)}</span> {unitLabel}
      </p>
    </div>
  );
}

/**
 * Single-series monthly bar chart. Data shape: [{ month: 'YYYY-MM-DD', total: number }].
 * Includes a visually hidden table so the figures are available to screen readers.
 */
export default function MonthlyBarChart({ title, description, data, loading, error, onRetry, unitLabel, emptyTitle, emptyDescription }) {
  const hasData = data.some((point) => Number(point.total) > 0);

  let body;
  if (loading) {
    body = <div className="h-64 animate-pulse rounded-lg bg-slate-50" aria-label="Loading chart" />;
  } else if (error) {
    body = <ErrorState compact title="Chart unavailable" message={error} onRetry={onRetry} />;
  } else if (!hasData) {
    body = (
      <div className="flex h-64 items-center justify-center">
        <EmptyState compact icon={BarChart3} title={emptyTitle} description={emptyDescription} />
      </div>
    );
  } else {
    body = (
      <>
        <div className="h-64" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }} barCategoryGap="28%">
              <CartesianGrid vertical={false} stroke={GRID_COLOR} />
              <XAxis
                dataKey="month"
                tickFormatter={formatMonthShort}
                tick={{ fontSize: 12, fill: AXIS_TEXT }}
                tickLine={false}
                axisLine={{ stroke: '#e2e8f0' }}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fontSize: 12, fill: AXIS_TEXT }}
                tickLine={false}
                axisLine={false}
                width={48}
              />
              <Tooltip
                cursor={{ fill: '#f0f7f2' }}
                content={<ChartTooltip unitLabel={unitLabel} />}
              />
              <Bar dataKey="total" fill={BAR_COLOR} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <table className="sr-only">
          <caption>{title}</caption>
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col">{unitLabel}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((point) => (
              <tr key={point.month}>
                <td>{formatMonthLong(point.month)}</td>
                <td>{point.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>
    );
  }

  return (
    <Card title={title} description={description}>
      {body}
    </Card>
  );
}
