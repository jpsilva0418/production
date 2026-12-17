"""Builds the four preview pages from templates + one shared set of real content."""
import sys, re, html
src, dst = sys.argv[1], sys.argv[2]
ARW = {
 'R': '<svg class="arw" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 8h11.5M9 3.5 13.5 8 9 12.5"/></svg>',
 'O': '<svg class="arw" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 11.5 11.5 4.5M5.5 4.5h6v6"/></svg>',
 'L': '<svg class="arw" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 8H2.5M7 3.5 2.5 8 7 12.5"/></svg>',
}
SALON = 'https://sassbykass.glossgenius.com/'
TILES = [
 ('bride-veil', 'A bride with a low, soft updo and a veil in the wind'),
 ('reel-bride', 'A bride in a sleek half-up style, getting ready'),
 ('bride-mother', 'A bride and her mother getting ready, soft updos'),
 ('autumn-lookback', 'A bride in a beaded gown looking back, polished waves'),
 ('bridesmaids', 'A bride and six bridesmaids in pale yellow'),
 ('autumn-embrace', 'A bride with a sleek low bun, autumn light'),
]
QUOTES = [
 ('All the girls looked fabulous and were so happy with their hair.', 'Highly Recommend!'),
 ('Everyone’s hair lasted well over 12 hours.', 'Amazing Experience'),
 ('I did a lot of dancing and my updo kept perfectly throughout.', 'Would definitely recommend!'),
 ('She did 9 people’s hair and got us AHEAD of schedule.', 'Hire Hire Hire'),
]
FACTS = ['Lived-in color', 'Hand-tied extensions', 'Bridal', 'Wife &amp; mama', 'Follower of Christ', 'Hot pilates', 'Lover of pizza', 'Bravo connoisseur', 'Sweetest tooth', 'Yapper']
ROMAN = ['I', 'II', 'III', 'IV']
def tiles():
    return '\n'.join(f'<figure class="t"><div class="t-im"><img src="img/{n}.webp" width="720" height="900" alt="{html.escape(a)}" loading="lazy" decoding="async"></div><figcaption class="t-n">{i+1:02d}</figcaption></figure>' for i,(n,a) in enumerate(TILES))
def quotes():
    return '\n'.join(f'<figure class="q" data-q><blockquote class="q-t"><p>{q}</p></blockquote><figcaption class="q-f">From &ldquo;{f}&rdquo;</figcaption></figure>' for q,f in QUOTES)
def dots(kind):
    lab = (lambda i: ROMAN[i]) if kind == 'roman' else (lambda i: f'{i+1:02d}')
    return ''.join(f'<button class="q-d" type="button" data-qd aria-label="Review {i+1} of 4">{lab(i)}</button>' for i in range(4))
def facts(sep):
    return sep.join(f'<span class="f">{x}</span>' for x in FACTS)
HEAD = '''<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="pv.css">'''
MENU = '''<div class="menu" data-menu id="menu" role="dialog" aria-modal="true" aria-label="Menu">
<button class="menu-x" type="button" data-menu-close aria-label="Close menu"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg></button>
<img class="menu-logo" src="img/logo-%(logo)s.webp" width="1106" height="452" alt="Sass by Kass">
<nav class="menu-nav" aria-label="Menu">
<a href="v%(v)s.html" aria-current="page">Home</a>
<a href="#" data-soon="Bridal Services">Bridal Services</a>
<a href="#" data-soon="Portfolio">Portfolio</a>
<a href="#" data-soon="Reviews">Reviews</a>
<a href="''' + SALON + '''" target="_blank" rel="noopener">In-Salon Services ''' + ARW['O'] + '''</a>
</nav>
<a class="menu-cta" href="#" data-soon="Bridal Inquiry">Bridal Inquiry</a>
</div>'''
BIO = {
 'LEAD': 'I’m Kass &mdash; a Massachusetts hairstylist, a follower of Christ, a wife and a mama.',
 'LEAD2': 'A Massachusetts hairstylist, a follower of Christ, a wife and a mama.',
 'LEAD4': 'A Massachusetts hairstylist for <span class="nb">lived-in</span> color, <span class="nb">hand-tied</span> extensions and bridal hair.',
 'B4': 'Away from the chair you’ll find me at hot pilates, on a beach for a good sunset, or watching Bravo with pizza.',
 'B1': 'Behind the chair I specialize in lived-in color, hand-tied extensions and bridal hair.',
 'B2': 'Away from it you’ll find me at hot pilates, on a beach for a good sunset, or watching Bravo with pizza and something sweet.',
 'B3': 'Fair warning: I’m a yapper.',
 'COFFEE': 'Iced decaf oatmilk &middot; 1 pump sugar &middot; 2 pumps almond &middot; 2 pumps coconut ;)',
}
for v in '123456':
    t = open(f'{src}/v{v}.html', encoding='utf8').read()
    def rep(m):
        k = m.group(1)
        if k == 'HEAD': return HEAD
        if k.startswith('ARW_'): return ARW[k[4:]]
        if k == 'SALON': return SALON
        if k == 'TILES': return tiles()
        if k == 'QUOTES': return quotes()
        if k.startswith('DOTS'): return dots('roman' if k.endswith('ROMAN') else 'num')
        if k.startswith('FACTS'): return facts(m.group(2) or '')
        if k.startswith('MENU'): return MENU % {'logo': (m.group(2) or 'ink'), 'v': v}
        if k in BIO: return BIO[k]
        if len(k)==2 and k[0] in 'QF' and k[1] in '1234': return QUOTES[int(k[1])-1][0 if k[0]=='Q' else 1]
        raise SystemExit(f'unknown token {k} in v{v}')
    t = re.sub(r'\{\{([A-Z0-9_]+)(?::([^}]*))?\}\}', rep, t)
    open(f'{dst}/v{v}.html', 'w', encoding='utf8').write(t)
    print(f'v{v}.html', len(t))
