import { Metadata } from 'next';
import { ComplianceHubView } from '@/components/compliance/ComplianceHubView';

export const metadata: Metadata = {
  title: 'Compliance',
};

export default function CompliancePage() {
  return <ComplianceHubView />;
}
