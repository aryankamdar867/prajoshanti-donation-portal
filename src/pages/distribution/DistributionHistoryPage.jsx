import { History } from 'lucide-react';
import ComingSoon from '../../components/common/ComingSoon';

export default function DistributionHistoryPage() {
  return (
    <ComingSoon
      title="Distribution History"
      description="Complete, permanent record of past distributions."
      icon={History}
      planned={[
        'Month-by-month distribution records',
        'Filter by beneficiary, month and status',
        'Verification details for each collection',
        'Historical records are retained and cannot be deleted',
      ]}
    />
  );
}
