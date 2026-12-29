import { ClipboardList } from 'lucide-react';
import ComingSoon from '../../components/common/ComingSoon';

export default function DistributionPage() {
  return (
    <ComingSoon
      title="Ration Distribution"
      description="Record ration collection by selected beneficiaries."
      icon={ClipboardList}
      planned={[
        'Look up selected beneficiaries for the current month',
        'Identity verification via authorised Aadhaar authentication',
        'Record quantity and unit distributed',
        'Mark collected / not collected',
        'One completed distribution per selection (database-enforced)',
      ]}
    />
  );
}
