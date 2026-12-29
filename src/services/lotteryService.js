import { supabase } from '../lib/supabase';
import { sanitiseSearch } from '../utils/beneficiary';
import { LOTTERY_RESULTS_PAGE_SIZE } from '../utils/constants';

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

export class LotteryAlreadyConductedError extends Error {
  constructor(message, drawId) {
    super(message);
    this.name = 'LotteryAlreadyConductedError';
    this.drawId = drawId || null;
  }
}

function toFriendlyError(error, fallback) {
  if (!error) return new Error(fallback);
  if (error.code === 'PL001') return new LotteryAlreadyConductedError(error.message, error.details);
  if (error.code === 'PL002' || error.code === 'PL003') return new Error(error.message);
  if (error.code === '42501') return new Error('You are not authorised to perform this action.');
  if (['PGRST202', 'PGRST204', 'PGRST205', '42883', '42P01', '42703'].includes(error.code)) {
    return new Error('The lottery database functions are missing. Apply database migration 007 in Supabase.');
  }
  const friendly = new Error(error.message || fallback);
  friendly.code = error.code;
  return friendly;
}

// Selection rows never include Aadhaar data: the snapshot columns hold only the
// beneficiary ID, name and age as they were on the lottery date.
const SELECTION_COLUMNS =
  'id, beneficiary_id, selection_order, priority_category, beneficiary_code, full_name_snapshot, age_at_draw, selected_at, collection_status';

/** Eligibility counts, expected breakdown and any existing lottery for a month. */
export async function getLotteryOverview(year, month) {
  const { data, error } = await requireClient().rpc('get_lottery_overview', { p_year: year, p_month: month });
  if (error) throw toFriendlyError(error, 'Could not load the lottery overview.');
  return data;
}

/**
 * Conducts the lottery on the server. `requestId` makes retries safe: sending
 * the same id again returns the same lottery instead of running a new one.
 */
export async function conductLottery(year, month, requestId) {
  const { data, error } = await requireClient().rpc('conduct_monthly_lottery', {
    p_year: year,
    p_month: month,
    p_request_id: requestId,
  });
  if (error) throw toFriendlyError(error, 'The lottery could not be conducted.');
  return data;
}

export async function listDraws({ page = 1, pageSize = 12 } = {}) {
  const from = (Math.max(1, page) - 1) * pageSize;
  const { data, error, count } = await requireClient()
    .from('lottery_draw_summary')
    .select('*', { count: 'exact' })
    .order('draw_year', { ascending: false })
    .order('draw_month', { ascending: false })
    .range(from, from + pageSize - 1);
  if (error) throw toFriendlyError(error, 'Could not load the lottery history.');
  return { rows: data ?? [], total: count ?? 0 };
}

export async function getDraw(id) {
  const { data, error } = await requireClient().from('lottery_draw_summary').select('*').eq('id', id).maybeSingle();
  if (error) throw toFriendlyError(error, 'Could not load this lottery.');
  return data;
}

export async function listSelections({ drawId, search = '', priority = '', page = 1, pageSize = LOTTERY_RESULTS_PAGE_SIZE }) {
  let query = requireClient()
    .from('lottery_selections')
    .select(SELECTION_COLUMNS, { count: 'exact' })
    .eq('lottery_draw_id', drawId);
  const term = sanitiseSearch(search);
  if (term) query = query.or(`beneficiary_code.ilike.*${term}*,full_name_snapshot.ilike.*${term}*`);
  if (priority) query = query.eq('priority_category', Number(priority));
  const from = (Math.max(1, page) - 1) * pageSize;
  const { data, error, count } = await query.order('selection_order', { ascending: true }).range(from, from + pageSize - 1);
  if (error) throw toFriendlyError(error, 'Could not load the lottery results.');
  return { rows: data ?? [], total: count ?? 0 };
}

/** Every selection of a lottery, in selection order (for export). */
export async function fetchAllSelections(drawId) {
  const pageSize = 1000;
  const all = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await requireClient()
      .from('lottery_selections')
      .select(SELECTION_COLUMNS)
      .eq('lottery_draw_id', drawId)
      .order('selection_order', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw toFriendlyError(error, 'Could not load the lottery results for export.');
    all.push(...(data ?? []));
    if (!data || data.length < pageSize) return all;
  }
}

/** Lotteries in which a beneficiary was selected (profile page). */
export async function listSelectionsForBeneficiary(beneficiaryId, limit = 24) {
  const { data, error } = await requireClient()
    .from('lottery_selections')
    .select('id, priority_category, selected_at, collection_status, lottery_draw_id, lottery_draws(draw_year, draw_month)')
    .eq('beneficiary_id', beneficiaryId)
    .order('selected_at', { ascending: false })
    .limit(limit);
  if (error) throw toFriendlyError(error, 'Could not load lottery history.');
  return data ?? [];
}
