import { supabase } from '../lib/supabase';

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

/** Aggregated statistics and monthly series (RPC: get_dashboard_summary). */
export async function fetchDashboardSummary(months = 6) {
  const { data, error } = await requireClient().rpc('get_dashboard_summary', { p_months: months });
  if (error) throw error;
  return {
    stats: {
      total_registered: 0,
      eligible: 0,
      selected_this_month: 0,
      pending_collection: 0,
      collected_this_month: 0,
      completed_distributions: 0,
      ...(data?.stats ?? {}),
    },
    currentLottery: data?.current_lottery ?? null,
    monthlyRegistrations: data?.monthly_registrations ?? [],
    monthlyDistributions: data?.monthly_distributions ?? [],
  };
}

/** Most recent registrations. Masked Aadhaar is never selected for this list. */
export async function fetchRecentRegistrations(limit = 5) {
  const { data, error } = await requireClient()
    .from('beneficiaries')
    .select('id, beneficiary_code, full_name, registration_date, registration_status, has_disability')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

/** Most recent lottery draws (excluding drafts). */
export async function fetchRecentLotteryDraws(limit = 4) {
  const { data, error } = await requireClient()
    .from('lottery_draws')
    .select('id, draw_month, draw_year, target_count, total_selected, draw_status, conducted_at, created_at')
    .neq('draw_status', 'draft')
    .order('draw_year', { ascending: false })
    .order('draw_month', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}
