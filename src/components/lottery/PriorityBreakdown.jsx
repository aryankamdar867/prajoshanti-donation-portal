import { formatNumber } from '../../utils/formatters';
import { LOTTERY_POLICY_TEXT, PRIORITY_CATEGORY } from '../../utils/constants';

/**
 * Eligible vs. selected (or expected) women per priority category.
 * `selected` is the actual result after a lottery, or the expected allocation before it.
 */
export default function PriorityBreakdown({ eligible, selected, selectedLabel = 'Expected selection', target, showPolicy = false }) {
  const rows = [1, 2, 3].map((p) => ({ p, eligible: eligible?.[p] ?? 0, selected: selected?.[p] ?? 0 }));
  const totalEligible = rows.reduce((sum, r) => sum + r.eligible, 0);
  const totalSelected = rows.reduce((sum, r) => sum + r.selected, 0);

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th scope="col" className="py-2 pr-4 font-medium">Category</th>
            <th scope="col" className="py-2 pr-4 text-right font-medium">Eligible</th>
            <th scope="col" className="py-2 text-right font-medium">{selectedLabel}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => (
            <tr key={row.p}>
              <td className="py-2.5 pr-4">
                <span className="font-medium text-slate-900">{PRIORITY_CATEGORY[row.p]}</span>
                {showPolicy && <span className="block text-xs text-slate-500">{LOTTERY_POLICY_TEXT[row.p]}</span>}
              </td>
              <td className="py-2.5 pr-4 text-right tabular-nums text-slate-700">{formatNumber(row.eligible)}</td>
              <td className="py-2.5 text-right font-semibold tabular-nums text-slate-900">{formatNumber(row.selected)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-slate-200">
          <tr>
            <th scope="row" className="py-2.5 pr-4 font-semibold text-slate-900">Total</th>
            <td className="py-2.5 pr-4 text-right font-semibold tabular-nums text-slate-900">{formatNumber(totalEligible)}</td>
            <td className="py-2.5 text-right font-semibold tabular-nums text-slate-900">
              {formatNumber(totalSelected)}
              {target ? <span className="font-normal text-slate-500"> / {formatNumber(target)}</span> : null}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
