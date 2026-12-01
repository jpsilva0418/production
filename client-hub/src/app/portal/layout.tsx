import { Shell } from '@/components/ui';
import { requireClient } from '@/lib/auth';

const NAV: [string, string][] = [
  ['/portal', 'Home'],
  ['/portal/requests', 'Requests'],
  ['/portal/files', 'Files'],
  ['/portal/agreements', 'Contracts'],
  ['/portal/billing', 'Billing'],
];

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const me = await requireClient();
  return (
    <Shell nav={NAV} sub="Client portal" name={me.name || me.email}>
      {children}
    </Shell>
  );
}
