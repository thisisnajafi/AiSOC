import { ExecutiveDigest } from '@/components/reports/ExecutiveDigest';

export const metadata = { title: 'Executive Digest' };

export default function ExecutiveDigestPage() {
  // AppShell already pads the main column — no nested p-6 / max-w that
  // leaves grey gutters beside the TopBar.
  return <ExecutiveDigest />;
}
