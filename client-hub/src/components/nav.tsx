'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function NavLinks({ nav }: { nav: [string, string][] }) {
  const path = usePathname();
  const home = nav[0]?.[0];
  return (
    <nav className="mx-auto max-w-6xl overflow-x-auto px-4" aria-label="Main">
      <ul className="flex gap-1 pb-2">
        {nav.map(([href, label]) => {
          const on = href === home ? path === href : path.startsWith(href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={on ? 'page' : undefined}
                className={`block whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-semibold ${on ? 'bg-accent text-white' : 'text-graphite hover:bg-panel'}`}
              >
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
