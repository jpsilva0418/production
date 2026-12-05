import { SITE } from '../consts';

export interface SeoInput {
  title?: string;
  description?: string;
  path?: string;
  image?: string;
  type?: 'website' | 'article';
  noindex?: boolean;
}

/** DEMO: every page is noindex,nofollow,noarchive by default. This build must never
 *  compete with anything the client already has in search. Flip only at a real launch. */
export function resolveSeo(input: SeoInput = {}) {
  const title = input.title ? `${input.title} · ${SITE.name}` : `${SITE.name} — ${SITE.tagline}`;
  const description = input.description ?? SITE.description;
  const canonical = new URL(input.path ?? '/', SITE.url).href;
  const image = new URL(input.image ?? '/media/og-default.jpg', SITE.url).href;
  return { title, description, canonical, image, type: input.type ?? 'website', noindex: input.noindex ?? true };
}

export const BUSINESS_ID = `${SITE.url}/#business`;

/** HairSalon structured data — only facts from the supplied materials. No street
 *  address (none supplied), no opening hours, no price range, no ratings. */
export function businessJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'HairSalon',
    '@id': BUSINESS_ID,
    name: SITE.name,
    description: SITE.description,
    url: SITE.url,
    telephone: SITE.phoneE164,
    email: SITE.email,
    slogan: SITE.tagline,
    image: new URL('/media/og-default.jpg', SITE.url).href,
    sameAs: [SITE.instagram.url, SITE.booking],
    address: { '@type': 'PostalAddress', addressRegion: SITE.area.regionCode, addressCountry: 'US' },
    areaServed: { '@type': 'State', name: SITE.area.region },
    founder: { '@type': 'Person', name: 'Kassandra Ortiz', alternateName: SITE.nick, jobTitle: 'Bridal hair stylist' },
    knowsAbout: [...SITE.specialties],
  };
}

export function serviceJsonLd(input: { name: string; description: string; path: string; serviceType: string }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: input.name,
    description: input.description,
    serviceType: input.serviceType,
    url: new URL(input.path, SITE.url).href,
    provider: { '@id': BUSINESS_ID },
  };
}

export function breadcrumbJsonLd(crumbs: { name: string; path: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: new URL(c.path, SITE.url).href })),
  };
}

/** WebSite entity for the home page (name + publisher only; no search action — the site has none). */
export function websiteJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE.name,
    url: SITE.url,
    inLanguage: 'en-US',
    publisher: { '@id': BUSINESS_ID },
  };
}
