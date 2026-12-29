import { FileSpreadsheet } from 'lucide-react';
import ComingSoon from '../../components/common/ComingSoon';

export default function ReportsPage() {
  return (
    <ComingSoon
      title="Reports & Exports"
      description="Generate reports and export programme data."
      icon={FileSpreadsheet}
      planned={[
        'Monthly lottery result reports',
        'Distribution summaries by month',
        'Beneficiary registers by priority category',
        'CSV / Excel export with masked identifiers',
        'Audit log review',
      ]}
    />
  );
}
