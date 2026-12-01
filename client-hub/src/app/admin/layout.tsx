import { Shell } from '@/components/ui';
import { requireAdmin } from '@/lib/auth';

const NAV: [string, string][] = [
  ['/admin', 'Dashboard'],
  ['/admin/inquiries', 'Inquiries'],
  ['/admin/clients', 'Clients'],
  ['/admin/requests', 'Requests'],
  ['/admin/agreements', 'Contracts'],
  ['/admin/billing', 'Billing'],
  ['/admin/settings', 'Prices & services'],
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = await requireAdmin();
  return (
    <Shell nav={NAV} sub="CRM" name={me.name || me.email}>
      {children}
    </Shell>
  );
}
