# Bruder Brewery & Kitchen — website concepts

Prepared by JP Silva Digital as a free pitch demo for Bruder (Oviedo, FL). Not a live site.
Open `index.html` to choose a concept. Plain HTML, CSS and JavaScript; no build step. `node build.mjs --out <dir>` copies the site for the demos host.

| Page | What it is |
|---|---|
| `a/` The Taproom | Dark and gold, closest to the current brand. Tap list / menu / hours in one tabbed block beside the story, plus a beer-and-dish pairing explorer. |
| `b/` Tropical | Bright, colour-blocked. A hero that changes with the bottle, three large booking doors, a 16-card beer wall, the full menu by section. |
| `c/` The Table | Warm editorial, restaurant-first. Reservation bar in the hero, events as a calendar, the full menu printed on the page. |
| `dashboard/` Owner view | Sample weekly dashboard. The "Requests from this demo" list is real: it shows what you submit in A, B and C on the same device. |

## In all three
- Reserve a table (time slots come from the opening hours), save a spot at an event night, private-event inquiry.
- All 16 beers and all 31 dishes as real text, with the beer pairings printed on Bruder's menu.
- Open-now status, tap-to-call, directions, WhatsApp; a booking button always on screen on phones.
- One content file: `shared/data.js` (beers, menu, hours, events, reviews).

## Where the content comes from
Bruder's own website and menu PDFs (beers, prices, dishes, pairings, copy, photos, logo, award logos), plus the research pack's fact sheet. Nothing about Bruder was invented. Booking forms send nothing; requests stay in the browser.

## Still to confirm with Bruder (shown as dashed gold "confirm" tags)
- Business name to use (US Bruder / Bruder Brewery & Kitchen / Bruder Latin Restaurant & Brewery)
- Sunday closing time (site says 9:00 PM, Facebook says 9:30 PM)
- Founder names (site: Héctor and Danny; press: Héctor and Julián). The demos say "two brothers" and name no one.
- Whether beer is brewed on site yet. The demos make no on-site brewing claim.
- Award count (17, 18+ and 14+ all appear in sources)
- Weekly event schedule (taken from Facebook posts, Nov 2026) and event start times, which are placeholders
- Private-event minimum, capacity and pricing
- Live Google rating and permission to quote the two Google reviewers
- Imperial Stout price ($6.50 as printed, looks low)
- Which reservation system, if any, the forms should feed

## Not included
- No cocktail or wine list (none was available)
- No map image or embed (address card and a directions link instead)
- Spanish version: footer stub in A only
- Customer photos from Untappd, Yelp or Google, and the old site's testimonials, were deliberately left out

## What beats the current site
- Menu and beer details are text on the page instead of 31 MB of PDFs and flattened image cards
- Reserve, events and private-event actions exist and are one tap away; the phone number is tappable
- Weekly events appear on the site at all
- A descriptive page title and Brewery/Restaurant structured data (concept A)

## Self-check (headless Chromium)
- Initial phone load: A 93 KB, B 172 KB, C 140 KB (target was under 1 MB)
- One H1 per page, no horizontal overflow at 390 px or 1280 px, no console errors
- Booking flows completed in all three concepts and appeared in the owner view
- Not run: Lighthouse, real-device testing, screen-reader pass
