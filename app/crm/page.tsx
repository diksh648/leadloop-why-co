import type { Metadata } from 'next';
import CrmDashboard from '@/components/CrmDashboard';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader from '@/components/SiteHeader';

export const metadata: Metadata = {
  title: 'CRM dashboard',
  description: 'Every lead from web chat and WhatsApp, updated live.',
};

export default function CrmPage() {
  return (
    <div className="site-shell">
      <SiteHeader active="crm" />
      <main className="crm-main">
        <CrmDashboard />
      </main>
      <SiteFooter />
    </div>
  );
}
