import { RefreshCw } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import ErrorState from '../../components/common/ErrorState';
import StatsGrid from '../../components/dashboard/StatsGrid';
import MonthlyBarChart from '../../components/dashboard/MonthlyBarChart';
import RecentRegistrationsTable from '../../components/dashboard/RecentRegistrationsTable';
import RecentLotteryResults from '../../components/dashboard/RecentLotteryResults';
import QuickActions from '../../components/dashboard/QuickActions';
import LotteryStatusCard from '../../components/dashboard/LotteryStatusCard';
import { useDashboardData } from '../../hooks/useDashboardData';

export default function DashboardPage() {
  const {
    stats,
    currentLottery,
    monthlyRegistrations,
    monthlyDistributions,
    recentRegistrations,
    recentDraws,
    loading,
    errors,
    reload,
  } = useDashboardData({ months: 6 });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Overview of registrations, lottery selection and ration distribution."
        actions={
          <button type="button" onClick={reload} className="btn-secondary" disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
        }
      />

      {errors.summary && !loading && (
        <div className="card">
          <ErrorState
            compact
            title="Dashboard statistics could not be loaded"
            message={`${errors.summary}. Confirm that all database migrations have been applied.`}
            onRetry={reload}
          />
        </div>
      )}

      <StatsGrid stats={stats} loading={loading} error={Boolean(errors.summary)} />

      <LotteryStatusCard
        lottery={currentLottery}
        eligible={stats?.eligible ?? 0}
        loading={loading}
        error={errors.summary}
        onRetry={reload}
      />

      <QuickActions />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <MonthlyBarChart
          title="Monthly registrations"
          description="Women registered per month · last 6 months"
          data={monthlyRegistrations}
          loading={loading}
          error={errors.summary}
          onRetry={reload}
          unitLabel="registrations"
          emptyTitle="No registrations yet"
          emptyDescription="Monthly registration counts will appear once beneficiaries are registered."
        />
        <MonthlyBarChart
          title="Monthly ration distribution"
          description="Completed distributions per month · last 6 months"
          data={monthlyDistributions}
          loading={loading}
          error={errors.summary}
          onRetry={reload}
          unitLabel="distributions"
          emptyTitle="No distributions recorded"
          emptyDescription="Completed ration distributions will be charted here."
        />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <RecentRegistrationsTable
            rows={recentRegistrations}
            loading={loading}
            error={errors.registrations}
            onRetry={reload}
          />
        </div>
        <RecentLotteryResults draws={recentDraws} loading={loading} error={errors.draws} onRetry={reload} />
      </div>
    </div>
  );
}
