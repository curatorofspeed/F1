#!/usr/bin/env python3
"""Turn the marketplace (The Index Shop, Sell a card, seller dashboard) off or on.

    python3 tools/marketplace.py status
    python3 tools/marketplace.py off
    python3 tools/marketplace.py on

Nothing is deleted when it's off. shop.html, consign.html, seller.html, the
admin tools, the Supabase tables and every listing stay exactly as they are.
"off" only stops the public site from pointing at them:

  * static links: each marketplace link in the site's own pages is wrapped in
    an HTML comment, <!--MKT <a href="/shop">Shop</a> MKT-->, so the original
    markup is kept byte for byte and "on" just unwraps it;
  * scripts: index.html, hub.html and tools/build_v2_data.js carry a
    MARKET_ON switch that stops the shop data being fetched and shown;
  * vercel.json: temporary (307) redirects send /shop, /consign and /seller to
    the homepage, so old links and bookmarks don't land on a dead shop.

Run it from anywhere; it works on the repo it lives in. It is idempotent.
"""
import json, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent

# Exact link markup that only exists to send people to the marketplace.
LINKS = [
    # whole list items first, so hiding one doesn't leave an empty bullet
    '<li><a href="/shop">The Index Shop</a></li>',
    '<li><a href="/consign">Sell a card</a></li>',
    '<a href="/shop">Shop</a>',
    '<a href="/consign">Sell</a>',
    '<a href="/consign">Sell a card</a>',
    '<a href="/consign">Sell a Card</a>',
    '<a href="/shop.html">Shop</a>',
    '<a href="/consign.html">Sell a Card</a>',
    '<a href="/shop"><svg><use href="#i-shop"/></svg>The Index Shop</a>',
    '<a href="/consign"><svg><use href="#i-sell"/></svg>Sell a card</a>',
    '<a class="btn primary" href="/shop.html" style="background:var(--gold);color:#171204;border-color:var(--gold)">🛍️ The Index Shop — buy direct</a>',
    '<a class="btn ghost" href="/consign.html">💰 Sell your card</a>',
]

# Text that reads differently with the marketplace off: (on, off).
SWAPS = [
    ('index.html',
     '<nav aria-label="Marketplace">\n      <p class="side-h">Marketplace</p>',
     '<nav aria-label="Collect">\n      <p class="side-h">Collect</p>'),
    ('index.html', 'const MARKET_ON=true;', 'const MARKET_ON=false;'),
    ('hub.html', 'const MARKET_ON=true;', 'const MARKET_ON=false;'),
    ('tools/build_v2_data.js', 'const MARKET_ON = true;', 'const MARKET_ON = false;'),
]

REDIRECTS = [
    {"source": p, "destination": "/", "permanent": False}
    for p in ("/shop", "/shop.html", "/consign", "/consign.html", "/seller", "/seller.html")
]

# The marketplace pages themselves (and the admin) keep their own links.
SKIP = {'shop.html', 'consign.html', 'seller.html', 'admin.html', 'approval-console.html'}
SKIP_DIRS = {'.git', '.local-backup-2026-08-30', 'im2', 'mnt', 'node_modules', 'v2'}


def files():
    for p in sorted(ROOT.rglob('*')):
        rel = p.relative_to(ROOT)
        if not p.is_file() or rel.parts[0] in SKIP_DIRS or p.name in SKIP:
            continue
        if p.suffix == '.html' or rel.as_posix() == 'generate_sets_pages.js':
            yield p


HIDDEN = re.compile(r'(<!--MKT .*? MKT-->)', re.S)


def wrap(s):
    for link in LINKS:
        # replace only outside existing MKT comments, so nothing is ever nested
        parts = HIDDEN.split(s)
        s = ''.join(p if i % 2 else p.replace(link, '<!--MKT ' + link + ' MKT-->')
                    for i, p in enumerate(parts))
    return s


def unwrap(s):
    return re.sub(r'<!--MKT (.*?) MKT-->', r'\1', s, flags=re.S)


def set_redirects(on):
    p = ROOT / 'vercel.json'
    cfg = json.loads(p.read_text())
    keep = [r for r in cfg.get('redirects', []) if r not in REDIRECTS]
    cfg['redirects'] = keep if on else keep + REDIRECTS
    p.write_text(json.dumps(cfg, indent=2, ensure_ascii=False) + '\n')


def status():
    wrapped = bare = 0
    for p in files():
        s = p.read_text()
        wrapped += len(re.findall(r'<!--MKT .*? MKT-->', s, flags=re.S))
        outside = ''.join(p for i, p in enumerate(HIDDEN.split(s)) if not i % 2)
        bare += sum(outside.count(l) for l in LINKS)
    cfg = json.loads((ROOT / 'vercel.json').read_text())
    redirects = sum(r in cfg.get('redirects', []) for r in REDIRECTS)
    switches = {f: ('on' if on in (ROOT / f).read_text() else 'off' if off in (ROOT / f).read_text() else '?')
                for f, on, off in SWAPS if 'MARKET_ON' in on}
    print(f'links shown: {bare}   links hidden: {wrapped}   redirects: {redirects}/{len(REDIRECTS)}')
    for f, v in switches.items():
        print(f'  MARKET_ON in {f}: {v}')


def main(mode):
    if mode == 'status':
        return status()
    on = mode == 'on'
    changed = 0
    for p in files():
        s = p.read_text()
        t = unwrap(s) if on else wrap(s)
        if t != s:
            p.write_text(t)
            changed += 1
    for f, on_text, off_text in SWAPS:
        p = ROOT / f
        s = p.read_text()
        a, b = (off_text, on_text) if on else (on_text, off_text)
        if a in s:
            p.write_text(s.replace(a, b))
            changed += 1
        elif b not in s:
            sys.exit(f'{f}: expected text not found, nothing to swap:\n  {a!r}')
    set_redirects(on)
    print(f'marketplace {mode}: {changed} file(s) updated')
    status()


if __name__ == '__main__':
    if len(sys.argv) != 2 or sys.argv[1] not in ('on', 'off', 'status'):
        sys.exit(__doc__)
    main(sys.argv[1])
