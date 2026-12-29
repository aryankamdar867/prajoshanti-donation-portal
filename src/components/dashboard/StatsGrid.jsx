import { CheckCircle2, Clock, ShieldCheck, Ticket, Users } from 'lucide-react';
import StatCard from './StatCard';
import { formatNumber, currentMonthLabel } from '../../utils/formatters';

export default function StatsGrid({ stats, loading, error }) {
  const value = (key) => (error ? '—' : formatNumber(stats?.[key] ?? 0));
  const month = currentMonthLabel();

  const cards = [
    { key: 'total_registered', label: 'Total Registered Women', icon: Users, hint: 'Excludes archived records' },
    { key: 'eligible', label: 'Eligible Beneficiaries', icon: ShieldCheck, hint: 'Active and in a priority category' },
    { key: 'selected_this_month', label: 'Selected This Month', icon: Ticket, hint: month },
    { key: 'pending_collection', label: 'Pending Ration Collection', icon: Clock, hint: `From the ${month} draw` },
    { key: 'completed_distributions', label: 'Completed Distributions', icon: CheckCircle2, hint: 'All time' },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      {cards.map((card) => (
        <StatCard key={card.key} {...card} value={value(card.key)} loading={loading} />
      ))}
    </div>
  );
}
