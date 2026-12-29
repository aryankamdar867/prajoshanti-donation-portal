const IST = 'Asia/Kolkata';

const numberFormatter = new Intl.NumberFormat('en-IN');

export function formatNumber(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return numberFormatter.format(Number(value));
}

/** Formats an ISO date (YYYY-MM-DD) or timestamp as e.g. "07 Dec 2026". */
export function formatDate(value) {
  if (!value) return '—';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(value.length > 10 ? { timeZone: IST } : {}),
  });
}

/** "2026-12-01" -> "Dec 26" for compact chart axes. */
export function formatMonthShort(isoDate) {
  if (!isoDate) return '';
  const date = new Date(`${isoDate.slice(0, 10)}T00:00:00`);
  return date.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
}

/** "2026-12-01" -> "December 2026". */
export function formatMonthLong(isoDate) {
  if (!isoDate) return '';
  const date = new Date(`${isoDate.slice(0, 10)}T00:00:00`);
  return date.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

export function monthYearLabel(month, year) {
  if (!month || !year) return '—';
  return new Date(year, month - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

export function currentMonthLabel() {
  return new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: IST });
}

export function getInitials(text = '') {
  return text
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || 'A';
}
