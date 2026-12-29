import { COLLECTION_STATUS, PRIORITY_CATEGORY } from './constants';
import { formatDate, monthYearLabel } from './formatters';

const IST = 'Asia/Kolkata';

/** Current {year, month} in India. */
export function currentIstMonth(now = new Date()) {
  const [year, month] = new Intl.DateTimeFormat('en-CA', { timeZone: IST, year: 'numeric', month: '2-digit' })
    .format(now)
    .split('-')
    .map(Number);
  return { year, month };
}

export function addMonths({ year, month }, delta) {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** Years offered in the month picker: from the programme start to next year. */
export function yearOptions(now = new Date(), firstYear = 2026) {
  const { year } = addMonths(currentIstMonth(now), 1);
  const years = [];
  for (let y = Math.max(firstYear, year); y >= firstYear; y -= 1) years.push(y);
  return years;
}

export const MONTH_NAMES = Array.from({ length: 12 }, (_, i) =>
  new Date(2000, i, 1).toLocaleDateString('en-IN', { month: 'long' }),
);

export function priorityLabel(category) {
  return PRIORITY_CATEGORY[category] ?? `Priority ${category}`;
}

export function collectionLabel(status) {
  return COLLECTION_STATUS[status]?.label ?? status;
}

/** Same rule as public.lottery_allocation(): fill P1, then P2, then P3. */
export function expectedAllocation(eligible, target) {
  const p1 = Math.min(Math.max(eligible[1] ?? 0, 0), target);
  const p2 = Math.min(Math.max(eligible[2] ?? 0, 0), target - p1);
  const p3 = Math.min(Math.max(eligible[3] ?? 0, 0), target - p1 - p2);
  return { 1: p1, 2: p2, 3: p3, total: p1 + p2 + p3, shortfall: target - (p1 + p2 + p3) };
}

export function lotteryFileName(draw) {
  return `prajoshanti-lottery-${draw.draw_year}-${String(draw.draw_month).padStart(2, '0')}.xlsx`;
}

export const EXPORT_COLUMNS = [
  { key: 'order', header: 'Selection no.', type: Number, width: 12 },
  { key: 'code', header: 'Beneficiary ID', type: String, width: 18 },
  { key: 'name', header: 'Beneficiary name', type: String, width: 32 },
  { key: 'age', header: 'Age on lottery date', type: Number, width: 18 },
  { key: 'priority', header: 'Priority category', type: String, width: 30 },
  { key: 'selected', header: 'Selection date', type: String, width: 16 },
  { key: 'collection', header: 'Ration collection status', type: String, width: 24 },
];

/**
 * Rows for the Excel export. Only the lottery snapshot is exported: no Aadhaar
 * number, image, mobile number or address. Values are written as typed cells
 * (never formulas), so a name like "=HYPERLINK(...)" stays plain text.
 */
export function selectionExportRows(selections) {
  return selections.map((s) => ({
    order: s.selection_order,
    code: s.beneficiary_code ?? '',
    name: s.full_name_snapshot ?? '',
    age: s.age_at_draw ?? null,
    priority: priorityLabel(s.priority_category),
    selected: formatDate(s.selected_at),
    collection: collectionLabel(s.collection_status),
  }));
}

/** Two-column summary sheet for one lottery. */
export function drawSummaryRows(draw) {
  return [
    ['Lottery month', monthYearLabel(draw.draw_month, draw.draw_year)],
    ['Lottery date', formatDate(draw.lottery_date)],
    ['Conducted at', draw.conducted_at ? new Date(draw.conducted_at).toLocaleString('en-IN', { timeZone: IST }) : '—'],
    ['Conducted by', draw.conducted_by_email ?? '—'],
    ['Monthly target', draw.target_count],
    ['Total registered (excl. archived)', draw.total_registered],
    ['Eligible women', draw.eligible_total],
    ['Eligible · Priority 1', draw.eligible_priority_1],
    ['Eligible · Priority 2', draw.eligible_priority_2],
    ['Eligible · Priority 3', draw.eligible_priority_3],
    ['Selected women', draw.total_selected],
    ['Selected · Priority 1', draw.selected_priority_1],
    ['Selected · Priority 2', draw.selected_priority_2],
    ['Selected · Priority 3', draw.selected_priority_3],
    ['Shortfall', draw.shortfall],
    ['Pending ration collections', draw.pending_collections],
    ['Completed ration collections', draw.completed_collections],
    ['Eligibility policy version', draw.policy_version ?? '—'],
    ['Results checksum (SHA-256)', draw.results_sha256 ?? '—'],
  ];
}
