import { useCallback, useEffect, useState } from 'react';
import {
  fetchDashboardSummary,
  fetchRecentLotteryDraws,
  fetchRecentRegistrations,
} from '../services/dashboardService';

const EMPTY = {
  stats: null,
  currentLottery: null,
  monthlyRegistrations: [],
  monthlyDistributions: [],
  recentRegistrations: [],
  recentDraws: [],
};

/**
 * Loads all dashboard data from Supabase. Each section reports its own error
 * so one failing query doesn't blank the whole dashboard.
 */
export function useDashboardData({ months = 6 } = {}) {
  const [data, setData] = useState(EMPTY);
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    const [summary, registrations, draws] = await Promise.allSettled([
      fetchDashboardSummary(months),
      fetchRecentRegistrations(5),
      fetchRecentLotteryDraws(4),
    ]);

    setData({
      stats: summary.status === 'fulfilled' ? summary.value.stats : null,
      currentLottery: summary.status === 'fulfilled' ? summary.value.currentLottery : null,
      monthlyRegistrations: summary.status === 'fulfilled' ? summary.value.monthlyRegistrations : [],
      monthlyDistributions: summary.status === 'fulfilled' ? summary.value.monthlyDistributions : [],
      recentRegistrations: registrations.status === 'fulfilled' ? registrations.value : [],
      recentDraws: draws.status === 'fulfilled' ? draws.value : [],
    });
    setErrors({
      summary: summary.status === 'rejected' ? summary.reason?.message || 'Failed to load statistics' : null,
      registrations:
        registrations.status === 'rejected' ? registrations.reason?.message || 'Failed to load registrations' : null,
      draws: draws.status === 'rejected' ? draws.reason?.message || 'Failed to load lottery results' : null,
    });
    setLoading(false);
  }, [months]);

  useEffect(() => {
    load();
  }, [load]);

  return { ...data, loading, errors, reload: load };
}
