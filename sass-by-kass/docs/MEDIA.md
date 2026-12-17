# Media inventory — Sass by Kass

Every image and clip in this demo was supplied by the founder for this prospect (uploaded in
the build conversation, 2026-11-01). Nothing is stock; nothing is generated. Phone screen
recordings were cropped to 9:16, scaled to 720×1280, stripped of audio and given poster frames
(`scripts/media/import-client-media.sh`). Photos were EXIF-stripped and capped at 1400px.

## Before launch (not needed for a private demo)

- Confirm Kass has the right to publish each wedding photograph (photographer credit /
  licence) and her clients' consent to appear.
- A few frames show third-party brands (a prosecco label, a watch, a laptop logo,
  printed foils). Fine for a private demo; crop or swap for the live site if preferred.
- Replace the temporary "SK" monogram (`src/components/Mark.astro`, `public/favicon.svg`)
  with her real logo when she has one.

## Photographs · `src/assets/plates/`

| File | Size | Shows | Used |
|---|---|---|---|
| kass-portrait.jpg | 941×1260 | Kassandra, black blazer, hands in hair | Home ch. i, About title card |
| kass-laptop.jpg | 969×1295 | Kassandra holding a laptop | About "In motion" strip |
| docs/reference/kass-card.jpg | 1013×1400 | "Meet your hairstylist" social graphic (text baked in) | reference only, kept out of src/ so no build ever emits it — personal details are hers to publish |
| glam-blonde.jpg | 1051×1400 | Blonde glam waves, dark backdrop | Home work tiles, Follow strip, Extensions card, Work/Color |
| balayage-back.jpg | 1081×1400 | Blonde lived-in color from behind | Color card, Work/Color |
| brunette-dimension.jpg | 1058×1400 | Brunette lob with fine highlights | Home work tiles, Follow strip, Work/Color |
| bride-veil.jpg | 1059×1400 | Bride & groom, veil in the wind | Bridal card, Work/Bridal, Follow strip, OG card |
| autumn-embrace.jpg | 1050×1400 | Bride & groom, autumn, low bun | Home work tiles, Work/Bridal |
| autumn-lookback.jpg | 1314×1400 | Bride looking back, beaded gown | Home "Now booking brides", Work/Bridal |
| bride-mother.jpg | 1174×1400 | Bride & her mother getting ready | Work/Bridal |
| bridesmaids.jpg | 1320×1273 | Bride & six bridesmaids in yellow | Work/Bridal |
| first-dance.jpg | 1156×1400 | First dance under a tent | Work/Bridal |
| prosecco.jpg | 1315×1320 | Bride & bridesmaids getting ready | Work/Bridal |
| boat.jpg | 1187×1400 | Engagement session on a boat, half-up style | Styling card, Work/Occasions |

## Clips · `public/media/` (mp4 + webm + poster jpg, 720×1280, 30 fps, muted)

| File | Length | Shows | Used |
|---|---|---|---|
| hero-film | 9.6 s | Brunette dimensional color: foils, then the reveal (printed foils visible ~1 s) | Home hero, Work/Color |
| cine-film | 6.2 s | Long dark glam waves swept to one side, salon | Home pinned band, About strip, Work/Occasions, Extensions row |
| reel-blonde | 8.2 s | Blonde lived-in reveal with face-framing layers ("During"/"After" captions baked in) | Home work tiles, About strip, Color row, Work/Color |
| reel-bride | 7.7 s | Bride, sleek half-up style, getting-ready room | Home work tiles + brides section, About strip, Bridal row, Work/Bridal |

`og-default.jpg` (1200×630) is a crop of bride-veil.jpg.

## Second batch · "bridal best" from her Instagram (Dec 2026)

Imported with `scripts/media/import-bridal-best.sh`. Three items in the batch were already on the
site and were not imported again: the bride with her mother (= bride-mother), the bridesmaids with
the bottle (= prosecco) and the sleek half-up bride clip (= reel-bride).

| File | Shows | Used |
|---|---|---|
| gown-seated.jpg | Styled shoot: bride seated in a strapless gown, soft high updo | Home black-block photo, Portfolio/Bridal, Bridal carousel |
| bw-updo.jpg | Same shoot, black and white, sculpted high updo | Home photo band, Portfolio/Bridal, Bridal carousel |
| holiday-street.jpg | Same shoot, outside the hotel in holiday florals | Home photo band, Portfolio/Bridal |
| bouquet-bride.jpg | Blonde bride with bouquet, soft low updo | Home "Bridal" card, Portfolio/Bridal, Bridal carousel |
| veil-kiss.jpg | Bride and groom kiss, sleek low updo, long veil | Portfolio/Bridal, Bridal carousel |
| blonde-bun.jpg | Blonde textured high bun, profile | Portfolio/Updos |
| dark-updo.jpg | Dark twisted updo from behind | Home "Updos" card, Portfolio/Updos, Bridal carousel |
| soft-waves-robe.jpg | Bride in her robe, soft waves | Portfolio/Getting ready |
| fitting-film (3:4, 11.5 s) | Same styled shoot: the updo being finished, then the bride turning | Home photo band, Portfolio/Bridal, Bridal carousel |
| reel-bun (4:5, 8.6 s) | Blonde textured high bun, front and profile. Caption cropped away | Portfolio/Updos |
| reel-lowbun (4:5, 6.6 s) | Sleek textured low bun being finished. Caption cropped away | Portfolio/Updos |
| reel-waves (4:5, 13.7 s) | Blonde glam waves. Caption cropped away | Portfolio/Occasions |

To confirm with Kass before the real site launches: the styled-shoot photographs (gown-seated,
bw-updo, holiday-street) and the wedding photographs are photographers' images taken from her
Instagram; she should confirm she may use them on her website and whether a photo credit is wanted.
