#!/usr/bin/env python3
"""
F1 Radar — auction-house sale ingestion for f1cardindex.com
============================================================
Pattern mirrors Auction Radar (radar_worker.py): adapter -> normalize -> Supabase.
Runs on a GitHub Actions cron. Writes to a `f1_sales` table with status='pending'
so a human approves top-of-board sales before they go public.

WHAT'S FULLY BUILT & TESTED HERE (run `python f1_radar_worker.py --selftest`):
  - The card-title PARSER (driver / year / set / parallel / serial / grade / RC / cert)
  - The CLEANING rules (lot & non-card exclusion, currency -> USD)
  - The DEDUP rule (same physical card -> keep highest sale)
  - Normalization into the canonical sale schema

THE GOLDIN FETCH (now self-discovering — devtools optional):
  - _search_render() renders the page with Playwright and SNIFFS the JSON the
    page fetches from Goldin's own backend, then normalizes it (handles
    Algolia-style hits, GraphQL edges/node, and varied field names). It does
    NOT need the API endpoint or fragile DOM selectors. A DOM scrape of /item/
    links is the fallback if no JSON is seen.
  - The only thing to verify live is the SEARCH URL pattern (_search_urls):
    run once with Playwright installed + --dry-run and check the output. If it's
    empty, tweak _search_urls to match how goldin.co forms a search.
  - Optional fast path: set _SEARCH_API to hit the backend directly (skip the browser).
  - Item pages also expose title/grade/image via og: meta over plain HTTP
    (confirmed) — fetch_item_meta uses that without a browser.
"""
from __future__ import annotations
import os, re, sys, json, math, time, html, argparse, datetime as dt
from dataclasses import dataclass, field, asdict
from typing import Optional

try:
    import requests
except ImportError:
    requests = None

UA = "f1cardindex-radar/1.0 (+https://f1cardindex.com; contact: hello@f1cardindex.com)"

# ----------------------------------------------------------------------------
# WATCHLIST — drivers we track. `aliases` widen the search + title matching.
# Keep ids identical to state.drivers ids in index.html so boards line up.
# ----------------------------------------------------------------------------
DRIVERS = [
    {"id": "verstappen",  "name": "Max Verstappen",        "aliases": ["verstappen"]},
    {"id": "russell",     "name": "George Russell",        "aliases": ["russell"]},
    {"id": "antonelli",   "name": "Andrea Kimi Antonelli", "aliases": ["antonelli", "kimi antonelli"]},
    {"id": "leclerc",     "name": "Charles Leclerc",       "aliases": ["leclerc"]},
    {"id": "hamilton",    "name": "Lewis Hamilton",        "aliases": ["hamilton"]},
    {"id": "norris",      "name": "Lando Norris",          "aliases": ["norris"]},
    {"id": "piastri",     "name": "Oscar Piastri",         "aliases": ["piastri"]},
    {"id": "alonso",      "name": "Fernando Alonso",        "aliases": ["alonso"]},
    {"id": "stroll",      "name": "Lance Stroll",          "aliases": ["stroll"]},
    {"id": "sainz",       "name": "Carlos Sainz",          "aliases": ["sainz"]},
    {"id": "albon",       "name": "Alexander Albon",       "aliases": ["albon", "alex albon"]},
    {"id": "hadjar",      "name": "Isack Hadjar",          "aliases": ["hadjar"]},
    {"id": "lawson",      "name": "Liam Lawson",           "aliases": ["lawson", "liam lawson"]},
    {"id": "lindblad",    "name": "Arvid Lindblad",        "aliases": ["lindblad", "arvid lindblad"]},
    {"id": "gasly",       "name": "Pierre Gasly",          "aliases": ["gasly"]},
    {"id": "colapinto",   "name": "Franco Colapinto",      "aliases": ["colapinto"]},
    {"id": "ocon",        "name": "Esteban Ocon",          "aliases": ["ocon"]},
    {"id": "bearman",     "name": "Oliver Bearman",        "aliases": ["bearman"]},
    {"id": "hulkenberg",  "name": "Nico Hulkenberg",       "aliases": ["hulkenberg", "hülkenberg"]},
    {"id": "bortoleto",   "name": "Gabriel Bortoleto",     "aliases": ["bortoleto"]},
    {"id": "perez",       "name": "Sergio Perez",          "aliases": ["perez", "pérez", "sergio perez"]},
    {"id": "bottas",      "name": "Valtteri Bottas",       "aliases": ["bottas"]},
    # ---- F2/F3 prospects (tracked on the site's prospect boards) ----
    {"id": "ugochukwu",   "name": "Ugo Ugochukwu",         "aliases": ["ugochukwu"]},
    {"id": "camara",      "name": "Rafael Camara",         "aliases": ["camara", "câmara", "rafael camara"]},
    {"id": "montoya",     "name": "Sebastian Montoya",     "aliases": ["sebastian montoya", "sebastián montoya"]},
    {"id": "mini",        "name": "Gabriele Mini",         "aliases": ["gabriele mini", "gabriele minì"]},
    {"id": "fornaroli",   "name": "Leonardo Fornaroli",    "aliases": ["fornaroli"]},
    {"id": "dunne",       "name": "Alex Dunne",            "aliases": ["dunne", "alex dunne"]},
    {"id": "beganovic",   "name": "Dino Beganovic",        "aliases": ["beganovic", "beganović"]},
    {"id": "verschoor",   "name": "Richard Verschoor",     "aliases": ["verschoor"]},
    {"id": "crawford",    "name": "Jak Crawford",          "aliases": ["crawford", "jak crawford"]},
    {"id": "martins",     "name": "Victor Martins",        "aliases": ["martins", "victor martins"]},
    {"id": "maini",       "name": "Kush Maini",            "aliases": ["maini"]},
    {"id": "browning",    "name": "Luke Browning",         "aliases": ["browning", "luke browning"]},
    {"id": "durksen",     "name": "Joshua Durksen",        "aliases": ["durksen", "dürksen"]},
    # ---- on the site but untracked until Dec 2026: F2/F3 prospects, Tsunoda, legends ----
    # Full name first: Goldin and eBay search on aliases[0]. A bare surname only where it
    # can't be someone else (no "schumacher" = Mick, no "badoer" = Luca, no "hill"/"hunt").
    {"id": "tsunoda",     "name": "Yuki Tsunoda",          "aliases": ["yuki tsunoda", "tsunoda"]},
    {"id": "miyata",      "name": "Ritomo Miyata",         "aliases": ["ritomo miyata", "miyata"]},
    {"id": "leon",        "name": "Noel Leon",             "aliases": ["noel leon", "noel león"]},
    {"id": "tsolov",      "name": "Nikola Tsolov",         "aliases": ["nikola tsolov", "tsolov"]},
    {"id": "bilinski",    "name": "Roman Bilinski",        "aliases": ["roman bilinski", "bilinski"]},
    {"id": "goethe",      "name": "Oliver Goethe",         "aliases": ["oliver goethe"]},
    {"id": "boya",        "name": "Mari Boya",             "aliases": ["mari boya"]},
    {"id": "stenshorne",  "name": "Martinius Stenshorne",  "aliases": ["martinius stenshorne", "stenshorne"]},
    {"id": "inthraphuvasak", "name": "Tasanapol Inthraphuvasak", "aliases": ["tasanapol inthraphuvasak", "inthraphuvasak"]},
    {"id": "shields",     "name": "Cian Shields",          "aliases": ["cian shields"]},
    {"id": "villagomez",  "name": "Rafael Villagomez",     "aliases": ["rafael villagomez", "rafael villagómez", "villagomez", "villagómez"]},
    {"id": "vanhoepen",   "name": "Laurens van Hoepen",    "aliases": ["laurens van hoepen", "van hoepen"]},
    {"id": "bennett",     "name": "John Bennett",          "aliases": ["john bennett"]},
    {"id": "nael",        "name": "Theophile Nael",        "aliases": ["theophile nael", "théophile naël", "naël", "nael"]},
    {"id": "stromsted",   "name": "Noah Stromsted",        "aliases": ["noah stromsted", "noah strømsted", "stromsted", "strømsted"]},
    {"id": "taponen",     "name": "Tuukka Taponen",        "aliases": ["tuukka taponen", "taponen"]},
    {"id": "giusti",      "name": "Alessandro Giusti",     "aliases": ["alessandro giusti"]},
    {"id": "delpino",     "name": "Bruno del Pino",        "aliases": ["bruno del pino"]},
    {"id": "badoer",      "name": "Brando Badoer",         "aliases": ["brando badoer"]},
    {"id": "ho",          "name": "Christian Ho",          "aliases": ["christian ho"]},
    {"id": "sharp",       "name": "Louis Sharp",           "aliases": ["louis sharp"]},
    {"id": "wharton",     "name": "James Wharton",         "aliases": ["james wharton"]},
    {"id": "lacorte",     "name": "Nicola Lacorte",        "aliases": ["nicola lacorte", "lacorte"]},
    {"id": "xie",         "name": "Gerrard Xie",           "aliases": ["gerrard xie"]},
    {"id": "senna",       "name": "Ayrton Senna",          "aliases": ["ayrton senna", "senna"]},
    {"id": "schumacher",  "name": "Michael Schumacher",    "aliases": ["michael schumacher"]},
    {"id": "raikkonen",   "name": "Kimi Raikkonen",        "aliases": ["kimi raikkonen", "kimi räikkönen", "raikkonen", "räikkönen"]},
    {"id": "ricciardo",   "name": "Daniel Ricciardo",      "aliases": ["daniel ricciardo", "ricciardo"]},
    # ---- 2026 Topps Chrome first-card F2/F3 drivers ----
    {"id": "herta",       "name": "Colton Herta",          "aliases": ["colton herta", "herta"]},
    # the grandson sits above the 1972/74 champion so a "Jr" title lands on him
    {"id": "fittipaldijr", "name": "Emerson Fittipaldi Jr.", "aliases": ["emerson fittipaldi jr", "fittipaldi jr"]},
    {"id": "varrone",     "name": "Nico Varrone",          "aliases": ["nico varrone", "varrone"]},
    {"id": "depalo",      "name": "Matteo de Palo",        "aliases": ["matteo de palo", "de palo"]},
    {"id": "slater",      "name": "Freddie Slater",        "aliases": ["freddie slater"]},
    {"id": "colnaghi",    "name": "Mattia Colnaghi",       "aliases": ["mattia colnaghi", "colnaghi"]},
    {"id": "gladysz",     "name": "Maciej Gladysz",        "aliases": ["maciej gladysz", "maciej gładysz", "gladysz", "gładysz"]},
    {"id": "kanatole",    "name": "Kanato Le",             "aliases": ["kanato le"]},
    {"id": "kato",        "name": "Taito Kato",            "aliases": ["taito kato"]},
    {"id": "deligny",     "name": "Enzo Deligny",          "aliases": ["enzo deligny", "deligny"]},
    {"id": "yamakoshi",   "name": "Hiyu Yamakoshi",        "aliases": ["hiyu yamakoshi", "yamakoshi"]},
    {"id": "clerot",      "name": "Pedro Clerot",          "aliases": ["pedro clerot", "clerot"]},
    {"id": "mclaughlin",  "name": "Fionn McLaughlin",      "aliases": ["fionn mclaughlin"]},
    {"id": "nakamura",    "name": "Jin Nakamura",          "aliases": ["jin nakamura"]},
    {"id": "fbarrichello", "name": "Fernando Barrichello", "aliases": ["fernando barrichello"]},
    {"id": "yevandavid",  "name": "Yevan David",           "aliases": ["yevan david"]},
    {"id": "bhirombhakdi", "name": "Nandhavud Bhirombhakdi", "aliases": ["nandhavud bhirombhakdi", "bhirombhakdi"]},
    {"id": "benavides",   "name": "Brad Benavides",        "aliases": ["brad benavides", "benavides"]},
    # ---- legends in 2026 Topps Chrome ----
    {"id": "fangio",      "name": "Juan Manuel Fangio",    "aliases": ["juan manuel fangio", "fangio"]},
    {"id": "brabham",     "name": "Jack Brabham",          "aliases": ["jack brabham"]},
    {"id": "hakkinen",    "name": "Mika Hakkinen",         "aliases": ["mika hakkinen", "mika häkkinen", "hakkinen", "häkkinen"]},
    {"id": "prost",       "name": "Alain Prost",           "aliases": ["alain prost", "prost"]},
    {"id": "andretti",    "name": "Mario Andretti",        "aliases": ["mario andretti"]},
    {"id": "stewart",     "name": "Jackie Stewart",        "aliases": ["jackie stewart"]},
    {"id": "fittipaldi",  "name": "Emerson Fittipaldi",    "aliases": ["emerson fittipaldi"]},
    {"id": "damonhill",   "name": "Damon Hill",            "aliases": ["damon hill"]},
    {"id": "mansell",     "name": "Nigel Mansell",         "aliases": ["nigel mansell", "mansell"]},
    {"id": "scheckter",   "name": "Jody Scheckter",        "aliases": ["jody scheckter", "scheckter"]},
    {"id": "hunt",        "name": "James Hunt",            "aliases": ["james hunt"]},
    {"id": "grahamhill",  "name": "Graham Hill",           "aliases": ["graham hill"]},
]
ALIAS_TO_DRIVER = {a.lower(): d for d in DRIVERS for a in d["aliases"]}
# whole-word matching: "christian ho" must not match "Christian Horner", "le" must not match "Leclerc"
def _phrase(p):
    return re.compile(r"(?<![a-z\u00c0-\u024f])" + re.escape(p) + r"(?![a-z\u00c0-\u024f])")
DRIVER_PATS = [(d,
                [_phrase(x) for x in [d["name"].lower()] + [a.lower() for a in d["aliases"] if " " in a]],
                [_phrase(a.lower()) for a in d["aliases"] if " " not in a]) for d in DRIVERS]

# Currency -> approx USD (kept here so conversions are auditable; tune as needed)
FX_USD = {"USD": 1.0, "AUD": 0.65, "GBP": 1.27, "EUR": 1.10, "CAD": 0.73}

# Lots / non-cards we never want on a single-card board
LOT_PAT = re.compile(r"\b(lot of|lot:|complete set|\(\s*\d+\s*cards?\s*\)|\b\d+\s*card lot|pair\s*\(\s*\d+\s*\))(?!\w)", re.I)
NONCARD_PAT = re.compile(r"\b(ticket|program|magazine|poster|display case|toploader|one-?touch|supplies)\b", re.I)
# sealed product: boxes, cases and packs are not a single card's sale
SEALED_PAT = re.compile(
    r"\b(factory[- ]sealed|unopened|sealed (box|case|hobby|blaster|pack)|\d+\s*(packs?|boxes)\b|hobby case(?!\s*hits?\b)|case break|box break|"
    r"video game|super nintendo|snes|playstation|xbox)\b", re.I)
# memorabilia that is never a card, whatever else the title says
MEMO_PAT = re.compile(
    r"\b(photo[- ]matched|replica|mini helmet|serigraph|lithograph|print le|art print|framed print|canvas print|gicl[eé]e|signed photo|photograph|"
    r"8x10|11x14|1:12|1:18|1:43|diecast|die-cast|scale model)\b", re.I)
# things a card title may mention but a memorabilia title is *about*; only counted with no card signal
MEMO_NOUN_PAT = re.compile(
    r"\b(suit|overalls|helmet|gloves?|boots?|shoes?|visor|cap|hat|shirt|t-shirt|jersey|polo|jacket|pass|framed|"
    r"race[- ]worn|driver[- ]used|podium[- ]worn|"
    r"credential|lanyard|book|biography|flag|banner|print|photo|steering wheel|tyre|tire|wheel nut|bodywork)\b", re.I)
CARD_SIGNAL = re.compile(
    r"(\bcards?\b|refractor|\btopps\b|\bpanini\b|\bfutera\b|\bfiguritas\b|\brookie\b|\brc\b|autograph|"
    r"\bauto\b|\brelic\b|\bpatch\b|\bparallel\b|sapphire|\bchrome\b|\bdynasty\b|eccellenza|\bprizm\b|"
    r"superfractor|\bbooklet\b|#\s?[a-z]*-?\d)", re.I)

# A bare surname only counts as a driver if the title also carries an F1 signal —
# stops "Alexander Hamilton" / "Russell Westbrook" tagging as Lewis / George.
F1_SIGNAL = re.compile(
    r"(formula\s*1|formula\s*one|\bf1\b|grand\s*prix|eccellenza|lights\s*out|"
    r"(finest|carbon|turbo\s*attax)\s*(formula|f1)|(formula|f1)\s*(finest|carbon)|"
    r"(chrome|dynasty|sapphire)\s*(formula|f1)|(formula|f1)\s*(chrome|dynasty|sapphire))",
    re.I)
# Juniors' cards say F2 / F3 rather than F1. That wording lets a bare junior surname match
# ("Topps 2026 Chrome F2 Alexander Dunne"), but not an F1 driver's ("Bowman Carlos Perez ... F3").
# Keep in step with the site's tier:'prospect' drivers.
JUNIOR_SIGNAL = re.compile(r"\bf2\b|\bf3\b|formula\s*(?:2|3|two|three)\b", re.I)
JUNIOR_IDS = {"badoer", "beganovic", "benavides", "bennett", "bhirombhakdi", "bilinski", "boya", "browning", "camara",
              "clerot", "colnaghi", "crawford", "deligny", "delpino", "depalo", "dunne", "durksen", "fbarrichello",
              "fittipaldijr", "fornaroli", "giusti", "gladysz", "goethe", "herta", "ho", "inthraphuvasak", "kanatole",
              "kato", "lacorte", "leon", "maini", "martins", "mclaughlin", "mini", "miyata", "montoya", "nael",
              "nakamura", "sharp", "shields", "slater", "stenshorne", "stromsted", "taponen", "tsolov", "ugochukwu",
              "vanhoepen", "varrone", "verschoor", "villagomez", "wharton", "xie", "yamakoshi", "yevandavid"}

# Hard non-F1 markers — reject outright even if a name coincidentally matches.
NON_F1_PAT = re.compile(
    r"\b(upper deck|panini|nba|wnba|basketball|nfl|football|mlb|baseball|"
    r"pokemon|muhammad ali|boxing|hockey|nhl|soccer)\b", re.I)

GRADE_PATS = [
    (re.compile(r"\bPSA\s*(?:GEM\s*MT\s*)?10\b", re.I), "PSA 10"),
    (re.compile(r"\bPSA\s*9\b", re.I), "PSA 9"),
    (re.compile(r"\bPSA\s*8\b", re.I), "PSA 8"),
    (re.compile(r"\bPSA\s*(?:AUTH|authentic)\b", re.I), "PSA Auth"),
    (re.compile(r"\bBGS\s*9\.5\b", re.I), "BGS 9.5"),
    (re.compile(r"\bBGS\s*9\b", re.I), "BGS 9"),
    (re.compile(r"\bBGS\s*8\.5\b", re.I), "BGS 8.5"),
    (re.compile(r"\bSGC\s*10\b", re.I), "SGC 10"),
    (re.compile(r"\bSGC\s*9\.5\b", re.I), "SGC 9.5"),
    (re.compile(r"\bCGC\s*(?:AUTH|authentic)\b", re.I), "CGC Auth"),
]
SET_PATS = [
    (re.compile(r"\bsapphire\b", re.I), "Chrome Sapphire"),
    (re.compile(r"\bdynasty\b", re.I), "Dynasty"),
    (re.compile(r"\beccellenza\b", re.I), "Eccellenza"),
    (re.compile(r"\btopps\s+chrome\b", re.I), "Topps Chrome"),
    (re.compile(r"\bchrome\b", re.I), "Chrome"),
]
PARALLEL_PATS = [
    (re.compile(r"\bsuperfractor\b", re.I), "SuperFractor"),
    (re.compile(r"\bpadparadscha\b", re.I), "Padparadscha"),
    (re.compile(r"\b(red|gold|blue|green|purple|orange|black|pink)\s+refractor\b", re.I), None),  # color refractor
    (re.compile(r"\brefractor\b", re.I), "Refractor"),
    (re.compile(r"\b(red|gold|blue|green|purple|orange|black|pink)\b", re.I), None),  # bare color
]
SERIAL_PAT = re.compile(r"#?\s*(\d{1,3})\s*/\s*(\d{1,4})\b")
ONE_OF_ONE_PAT = re.compile(r"\b1\s*/\s*1\b")
YEAR_PAT = re.compile(r"\b(19|20)\d{2}\b")
CERT_PAT = re.compile(r"\b(?:cert|certification)?\s*#?\s*(\d{8,9})\b")  # PSA certs are 8-9 digits


@dataclass
class Sale:
    source: str
    source_item_id: str
    url: str
    title: str
    driver_id: Optional[str] = None
    driver_name: Optional[str] = None
    year: Optional[int] = None
    set_name: Optional[str] = None
    parallel: Optional[str] = None
    serial: Optional[str] = None
    is_one_of_one: bool = False
    is_rookie: bool = False
    grade: str = "Raw"
    cert: Optional[str] = None
    price_usd: Optional[float] = None
    price_original: Optional[float] = None
    currency: str = "USD"
    sale_type: Optional[str] = None      # auction | best_offer | buy_now
    sale_date: Optional[str] = None      # YYYY-MM-DD
    ends_at: Optional[str] = None        # ISO timestamp the auction closes (drives the site's live countdown)
    bids: Optional[int] = None
    image_url: Optional[str] = None
    status: str = "pending"              # pending | approved | rejected
    flags: list = field(default_factory=list)   # human-review hints
    ingested_at: str = field(default_factory=lambda: dt.datetime.now(dt.timezone.utc).isoformat())


# ----------------------------------------------------------------------------
# PARSER — the part that turns messy titles into structured cards.
# ----------------------------------------------------------------------------
def parse_title(title: str) -> dict:
    t = html.unescape(title or "")
    out: dict = {"flags": []}

    # driver — a full name (or multi-word alias) is enough on its own; a bare
    # surname only matches when an F1 signal is present in the title.
    low = t.lower()
    has_f1 = bool(F1_SIGNAL.search(t))
    has_jr = bool(JUNIOR_SIGNAL.search(t))
    for d, strong, surnames in DRIVER_PATS:
        if any(p.search(low) for p in strong) or \
           ((has_f1 or (has_jr and d["id"] in JUNIOR_IDS)) and any(p.search(low) for p in surnames)):
            out["driver_id"] = d["id"]; out["driver_name"] = d["name"]; break

    # year
    ym = YEAR_PAT.search(t)
    if ym: out["year"] = int(ym.group(0))

    # set
    for pat, name in SET_PATS:
        if pat.search(t): out["set_name"] = name; break

    # grade
    out["grade"] = "Raw"
    for pat, g in GRADE_PATS:
        if pat.search(t): out["grade"] = g; break

    # serial / 1-of-1
    if ONE_OF_ONE_PAT.search(t):
        out["is_one_of_one"] = True; out["serial"] = "1/1"
    sm = SERIAL_PAT.search(t)
    if sm:
        num, den = int(sm.group(1)), int(sm.group(2))
        out["serial"] = f"{num}/{den}"
        if num == 1 and den == 1: out["is_one_of_one"] = True

    # parallel (skip color words that are actually the serial context)
    for pat, name in PARALLEL_PATS:
        m = pat.search(t)
        if m:
            out["parallel"] = name or m.group(0).title()
            break

    # rookie
    if re.search(r"\b(rookie|\brc\b)\b", t, re.I): out["is_rookie"] = True

    # cert
    cm = CERT_PAT.search(t)
    if cm: out["cert"] = cm.group(1)

    # review flags
    if not out.get("driver_id"): out["flags"].append("no_driver_match")
    if not out.get("year"): out["flags"].append("no_year")
    return out


# ----------------------------------------------------------------------------
# CLEANING — encode the judgment calls (exclusions, currency).
# ----------------------------------------------------------------------------
def is_excluded(title: str) -> Optional[str]:
    if not title: return None
    if LOT_PAT.search(title): return "lot"
    if SEALED_PAT.search(title): return "sealed_product"
    if MEMO_PAT.search(title): return "memorabilia"
    if MEMO_NOUN_PAT.search(title) and not CARD_SIGNAL.search(title): return "memorabilia"
    if NONCARD_PAT.search(title): return "non_card"
    if NON_F1_PAT.search(title): return "non_f1"
    return None

def to_usd(price: float, currency: str) -> Optional[float]:
    if price is None: return None
    rate = FX_USD.get((currency or "USD").upper())
    if rate is None: return None
    return round(price * rate)


def build_sale(source: str, source_item_id: str, url: str, title: str,
               price: float, currency: str = "USD", sale_date: str = None,
               sale_type: str = None, bids: int = None, image_url: str = None,
               ends_at: str = None) -> Optional[Sale]:
    if not title: return None          # nothing to parse/match on
    excl = is_excluded(title)
    parsed = parse_title(title)
    s = Sale(source=source, source_item_id=source_item_id, url=url, title=title,
             price_original=price, currency=(currency or "USD").upper(),
             price_usd=to_usd(price, currency), sale_date=sale_date,
             sale_type=sale_type, bids=bids, image_url=image_url, ends_at=ends_at or None,
             **{k: v for k, v in parsed.items() if k != "flags"})
    s.flags = parsed.get("flags", [])
    if not s.driver_id and s.status != "rejected":
        s.status = "rejected"; s.flags.append("no_f1_driver")   # not an F1 driver's card
    if excl:
        s.status = "rejected"; s.flags.append(f"excluded:{excl}")
    # auto-flag big sales for human eyes before they hit the public board
    if s.price_usd and s.price_usd >= 25000 and s.status == "pending":
        s.flags.append("high_value_review")
    if s.currency != "USD":
        s.flags.append(f"fx:{s.currency}->USD")
    return s


GOLDIN_MIN_BP_FROM = "2024-06-22T00:00:00"   # Goldin auction lots ending after this pay at least $19 premium


def _goldin_min_bp(end) -> bool:
    """Does Goldin's $19 minimum premium apply to a lot ending at `end`? Goldin's own checkCutOffDate:
    the lot ended after 2024-06-22 00:00 UTC, or has no end date. A bare date (sale_date) counts from
    that day on, as Goldin's evening closes all land after midnight UTC."""
    if not end:
        return True
    e = str(end).strip().replace(" ", "T")
    return e[:19] > GOLDIN_MIN_BP_FROM if len(e) > 10 else e >= GOLDIN_MIN_BP_FROM[:10]


def paid_price(bid: float, premium, end=None, fixed: bool = False) -> Optional[int]:
    """What the buyer paid at Goldin, as goldin.co shows it on the lot page (its calculateBuyersPremium):
    the winning bid plus the buyer's premium -- and on auction lots ending after 2024-06-22 the premium
    is at least $19: any bid under $86.36 pays bid + $19 (Goldin's own cut-off, whatever the lot's rate).
    Fixed Price lots (calculateFixedPricePremium) have no minimum. Rounded half-up to the dollar (as SQL
    round() does in f1_closing_tick / f1_goldin_paid). None when the premium isn't a positive number."""
    try:
        bp, bid = float(premium), float(bid)
    except (TypeError, ValueError):
        return None
    if bp <= 0 or bid <= 0:
        return None
    if not fixed and bid < 86.36 and _goldin_min_bp(end):
        return int(math.floor(bid + 19 + 0.5))
    return int(math.floor(bid * (100 + bp) / 100 + 0.5))


def with_premium(s: "Sale", premium) -> None:
    """A SOLD Goldin lot is priced at what the buyer paid (bid + premium), like Goldin's own headline
    price, Card Ladder and the site's hand-entered records (Drew's call, Dec 18 2026). price_original
    keeps the winning bid. Live lots stay at the current bid. Safe to call twice."""
    if "price:with_premium" in s.flags:
        return
    paid = paid_price(s.price_original or s.price_usd or 0, premium, s.ends_at or s.sale_date, s.sale_type == "buy_now")
    if paid is None:
        return
    s.price_original = float(s.price_original or s.price_usd)
    s.price_usd = paid
    s.flags.append("price:with_premium")
    if paid >= 25000 and s.status == "pending" and "high_value_review" not in s.flags:
        s.flags.append("high_value_review")


# ----------------------------------------------------------------------------
# DEDUP — same physical card seen twice -> keep the higher sale.
# Identity key: cert if present, else (driver,set,parallel,serial,grade).
# ----------------------------------------------------------------------------
def _days_apart(a, b) -> int:
    try:
        return abs((dt.date.fromisoformat(str(a)[:10]) - dt.date.fromisoformat(str(b)[:10])).days)
    except Exception:
        return 0          # a missing date: treat as the same sale, as before


def dedup(sales: list[Sale]) -> list[Sale]:
    """Merge only true duplicates, keeping the higher price:
      - the same listing found twice (same source + item id), e.g. under two drivers' searches;
      - the same graded card (same cert) reported twice within a week, e.g. with and without
        buyer's premium. The same cert selling again weeks later is a resale and stays separate.
    Until Dec 2026 this also merged any two listings sharing driver + set + parallel + serial +
    grade (no year, card number or title), which silently dropped about a third of distinct cards."""
    out: list[Sale] = []
    pos_by_id: dict = {}
    pos_by_cert: dict = {}
    for s in sales:
        i = pos_by_id.get((s.source, s.source_item_id)) if s.source_item_id else None
        if i is None and s.cert:
            i = next((j for j in pos_by_cert.get(s.cert, []) if _days_apart(out[j].sale_date, s.sale_date) <= 7), None)
        if i is None:
            out.append(s)
            i = len(out) - 1
        elif (s.price_usd or 0) > (out[i].price_usd or 0):
            s.flags = sorted(set(s.flags + ["deduped_keep_higher"]))
            out[i] = s
        if s.source_item_id:
            pos_by_id[(s.source, s.source_item_id)] = i
        if s.cert and i not in pos_by_cert.setdefault(s.cert, []):
            pos_by_cert[s.cert].append(i)
    return out


# ----------------------------------------------------------------------------
# ADAPTERS
# ----------------------------------------------------------------------------
class Adapter:
    source = "base"
    base = ""
    def robots_ok(self, path: str, ignore_robots: bool = False) -> bool:
        if ignore_robots: return True
        try:
            from urllib import robotparser
            rp = robotparser.RobotFileParser(); rp.set_url(self.base + "/robots.txt"); rp.read()
            return rp.can_fetch(UA, self.base + path)
        except Exception:
            return True  # fail-open with our own polite rate limiting
    def search(self, driver: dict) -> list[Sale]:
        raise NotImplementedError


class GoldinAdapter(Adapter):
    source = "goldin"
    base = "https://goldin.co"

    # Confirmed live (captured from goldin.co): keyword search is a JSON POST,
    # no auth header. Lots come back under data["searchalgolia"]["lots"].
    LOTS_API = "https://d1wu47wucybvr3.cloudfront.net/api/lots_v2"
    IMG_BASE = "https://d2tt46f3mh26nl.cloudfront.net/public/Lots"

    def fetch_item_meta(self, url: str) -> dict:
        """Plain-HTTP og: meta extraction — CONFIRMED to work (title/grade/image)."""
        r = requests.get(url, headers={"User-Agent": UA}, timeout=20)
        h = r.text
        def og(p):
            m = re.search(r'<meta[^>]+property=["\']og:%s["\'][^>]+content=["\']([^"\']+)' % p, h, re.I)
            return html.unescape(m.group(1)) if m else None
        return {"title": og("title"), "image_url": og("image"), "url": url}

    def _query(self, driver: dict, sold: bool) -> list[dict]:
        """One lots_v2 POST. sold=False -> live 'Featured'; sold=True -> ended
        comps via the captured 'show_only':'Sold' param (queryType Highest_Bids)."""
        search = {"keyword": driver["aliases"][0], "size": 80, "from": 0,
                  "hasAnalyticsConsent": False}
        if sold:
            search["queryType"] = "Highest_Bids"
            search["show_only"] = "Sold"
        else:
            search["queryType"] = "Featured"
        try:
            r = requests.post(self.LOTS_API, json={"search": search}, timeout=25,
                              headers={"User-Agent": UA, "Content-Type": "application/json",
                                       "Origin": self.base, "Referer": self.base + "/"})
            data = r.json()
        except Exception as e:
            print(f"  [goldin] api error ({'sold' if sold else 'live'}): {str(e)[:70]}")
            return []
        return ((data or {}).get("searchalgolia") or {}).get("lots") or []

    def search(self, driver: dict) -> list[Sale]:
        """Two passes on Goldin's lots_v2: LIVE auctions + SOLD comps. Sold lots
        ingest directly (no more waiting for finalize to catch a lot we saw live).
        Deduped by lot id; if a lot shows in both, the live copy wins (still open)."""
        live_lots = self._query(driver, sold=False)
        sold_lots = self._query(driver, sold=True)
        if not live_lots and not sold_lots:
            print(f"  [goldin] both passes empty for {driver['id']} — render fallback")
            return self._render_fallback(driver)

        sales, seen = [], set()
        # live first so a lot appearing in both keeps its (still-open) live row
        for is_live_pass, lots in ((True, live_lots), (False, sold_lots)):
            for lot in lots:
                it = self._lot_to_item(lot)
                if not it or it["id"] in seen:
                    continue
                s = build_sale(self.source, it["id"], it["url"], it["title"], price=it["price"],
                               currency="USD", sale_date=it["sale_date"], sale_type=it["sale_type"],
                               bids=it["bids"], image_url=it["image_url"], ends_at=it.get("ends_at"))
                if not s or s.driver_id != driver["id"]:
                    continue
                if it["live"]:
                    s.flags.append("live_auction")     # current bid, NOT final — don't approve
                elif not is_live_pass:
                    s.flags.append("goldin_sold")      # settled comp from the sold pass
                if it["premium"]:
                    s.flags.append(f"buyer_premium:{it['premium']}")
                    if not it["live"]:
                        with_premium(s, it["premium"])     # sold: what the buyer paid
                seen.add(it["id"])
                sales.append(s)
        return sales

    def _lot_to_item(self, lot: dict) -> Optional[dict]:
        """Map a Goldin lots_v2 lot -> our normalized item dict."""
        title, slug = lot.get("title"), lot.get("meta_slug")
        if not (title and slug):
            return None
        try:
            price = float(lot["current_price"]) if lot.get("current_price") is not None else None
        except Exception:
            price = None
        status = (lot.get("status") or "").lower()
        lid, pimg = lot.get("lot_id"), lot.get("primary_image_name")
        return {
            "id": slug, "url": f"{self.base}/item/{slug}", "title": title, "price": price,
            "sale_date": (lot.get("end_timestamp") or "")[:10] or None,
            "ends_at": lot.get("end_timestamp") or None,
            "sale_type": "buy_now" if lot.get("auction_type") == "Fixed_Price" else "auction",
            "bids": (int(lot["number_of_bids"]) if lot.get("number_of_bids") else None),
            "image_url": self._img(lid, pimg),
            # Goldin's overtime state is "Extended_Bidding" — still open, still a live bid
            "live": status in ("live", "open", "active", "") or "extend" in status,
            "premium": lot.get("buyer_premium"),
        }

    def _img(self, lid, pimg):
        """a lot's photo: <lot path>/<image name>@1x -- or, when PSA hosts the photo, the image name is already its full
        address ("https://d1htnxwo4o0jhw.cloudfront.net/cert/.../small/x.jpg") and is the photo as it is. Gluing the lot
        path onto those made 37 broken photos in f1_sales (mended Dec 2026 by tools/fix_goldin_images.py)."""
        if not pimg:
            return None
        if re.match(r"https?://", str(pimg)):
            return re.sub(r"@1x$", "", str(pimg))
        return f"{self.IMG_BASE}/{lid}/{pimg}@1x" if lid else None

    def _render_fallback(self, driver: dict) -> list[Sale]:
        """Playwright render path — only used if the direct API call fails."""
        out = []
        for it in self._search_render(driver["aliases"][0]):
            s = build_sale(self.source, it["id"], it["url"], it.get("title"),
                           price=it.get("price"), currency=it.get("currency", "USD"),
                           sale_date=it.get("sale_date"), sale_type=it.get("sale_type"),
                           bids=it.get("bids"), image_url=it.get("image_url"))
            if s and s.driver_id == driver["id"]:
                out.append(s)
        return out

    def _search_urls(self, q: str):
        """Candidate result URLs to try (Goldin's marketplace lives at /buy).
        First that yields lots wins. --diagnose shows which one actually works."""
        from urllib.parse import quote
        qq = quote(q)
        return [f"{self.base}/buy?query={qq}",
                f"{self.base}/search?query={qq}",
                f"{self.base}/buy?search={qq}",
                f"{self.base}/search?q={qq}",
                f"{self.base}/buy?q={qq}",
                f"{self.base}/marketplace?query={qq}"]

    def _search_render(self, q: str) -> list[dict]:
        """Render Goldin with Playwright and SNIFF the JSON its own page fetches from
        the backend — robust to not knowing the exact API shape. DOM scrape of /item/
        links is the fallback. `pip install playwright && playwright install chromium`."""
        try:
            from playwright.sync_api import sync_playwright
        except ImportError:
            print("  [goldin] Playwright not installed and _SEARCH_API unset — skipping.", file=sys.stderr)
            return []
        out = []
        with sync_playwright() as p:
            br = p.chromium.launch()
            pg = br.new_page(user_agent=UA)
            captured = []
            def on_response(resp):
                if "application/json" in (resp.headers or {}).get("content-type", ""):
                    try: captured.append(resp.json())
                    except Exception: pass
            pg.on("response", on_response)
            for url in self._search_urls(q):
                captured.clear()
                try:
                    pg.goto(url, wait_until="domcontentloaded", timeout=40000)
                    pg.wait_for_timeout(6000)   # Goldin never goes networkidle; fixed wait for its API calls
                except Exception:
                    continue
                # 1) preferred: parse the backend JSON the page already fetched
                for blob in captured:
                    lots = find_lot_array(blob)
                    if lots:
                        out = [x for x in (normalize_goldin_lot(self.base, l) for l in lots) if x]
                        if out: break
                if out: break
                # 2) fallback: scrape rendered /item/ links from the DOM
                dom = self._scrape_dom(pg)
                if dom: out = dom; break
            br.close()
        return out

    def _scrape_dom(self, pg) -> list[dict]:
        seen, rows = set(), []
        for a in pg.query_selector_all("a[href*='/item/']"):
            href = a.get_attribute("href") or ""
            if "/item/" not in href: continue
            url = href if href.startswith("http") else self.base + href
            if url in seen: continue
            seen.add(url)
            txt = (a.inner_text() or "").strip()
            pm = re.search(r"\$([\d,]+)", txt)
            img = a.query_selector("img")
            rows.append({"id": url.rstrip("/").split("/")[-1], "url": url,
                         "title": txt.split("\n")[0] if txt else None,
                         "price": float(pm.group(1).replace(",", "")) if pm else None,
                         "currency": "USD", "sale_date": None, "sale_type": None,
                         "bids": None, "image_url": (img.get_attribute("src") if img else None)})
        return rows


# --- Goldin JSON sniffing (robust to unknown backend shape) -----------------
_TITLE_KEYS = ("title", "name", "lottitle", "itemtitle", "lotname")
_PRICE_KEYS = ("soldprice", "finalprice", "saleprice", "hammerprice", "winningbid",
               "currentbid", "highbid", "currentprice", "price", "amount")
_ID_KEYS    = ("slug", "objectid", "id", "lotid", "itemid", "_id")
_DATE_KEYS  = ("soldat", "closedat", "enddate", "endtime", "saledate", "closedon")
_IMG_KEYS   = ("image", "imageurl", "imageurls", "images", "thumbnail", "thumb", "primaryimage")
_BID_KEYS   = ("bidcount", "bids", "numbids", "totalbids")

def _lc(d): return {str(k).lower(): v for k, v in d.items()} if isinstance(d, dict) else {}
def _first(d, keys):
    for k in keys:
        if k in d and d[k] not in (None, "", []): return d[k]
    return None
def is_lot_like(d) -> bool:
    if not isinstance(d, dict): return False
    dl = _lc(d)
    return _first(dl, _TITLE_KEYS) is not None and (
        _first(dl, _PRICE_KEYS) is not None or _first(dl, _BID_KEYS) is not None
        or "/item/" in str(_first(dl, _ID_KEYS) or ""))
def find_lot_array(blob, _depth=0):
    """Recursively locate the first array of lot-like dicts inside arbitrary JSON."""
    if _depth > 8: return []
    if isinstance(blob, list):
        sample = [x for x in blob[:5] if isinstance(x, dict)]
        if sample and sum(1 for x in sample if is_lot_like(x)) >= max(1, len(sample) // 2):
            return [x for x in blob if isinstance(x, dict)]
        for x in blob:
            got = find_lot_array(x, _depth + 1)
            if got: return got
        return []
    if isinstance(blob, dict):
        for k in ("hits", "results", "items", "lots", "data", "edges", "records", "documents"):
            if k in blob:
                got = find_lot_array(blob[k], _depth + 1)
                if got: return got
        for v in blob.values():
            got = find_lot_array(v, _depth + 1)
            if got: return got
    return []
def _money(v):
    if v is None: return None
    if isinstance(v, (int, float)): return float(v)
    m = re.search(r"[\d,.]+", str(v))
    return float(m.group(0).replace(",", "")) if m else None
def normalize_goldin_lot(base, lot):
    d = _lc(lot)
    if isinstance(d.get("node"), dict): d = _lc(d["node"])   # GraphQL edges -> node
    slug, title = _first(d, _ID_KEYS), _first(d, _TITLE_KEYS)
    if not (slug and title): return None
    img = _first(d, _IMG_KEYS)
    if isinstance(img, list): img = img[0] if img else None
    if isinstance(img, dict): img = img.get("url") or img.get("src")
    date = _first(d, _DATE_KEYS)
    slug_s = str(slug)
    return {"id": slug_s,
            "url": slug_s if slug_s.startswith("http") else f"{base}/item/{slug_s}",
            "title": title, "price": _money(_first(d, _PRICE_KEYS)),
            "currency": (d.get("currency") or "USD"),
            "sale_date": (str(date)[:10] if date else None), "sale_type": "auction",
            "bids": _first(d, _BID_KEYS), "image_url": img}

def fanatics_url(rec: dict) -> Optional[str]:
    """A Fanatics sales-history record -> its sale page on www.fanaticscollect.com, built the way
    Fanatics' own sales-history site links its rows: /buy-now/<listingUuid> when marketplaceSource is
    'bo', else /<auctionType>/<listingUuid> for WEEKLY and PREMIER auctions. None for anything else
    (legacy PWCC-era FIXED / MONTHLY / FLASH pages 404 or redirect to a later listing of the card)."""
    uid, at = rec.get("listingUuid"), (rec.get("auctionType") or "").upper()
    if not uid:
        return None
    if (rec.get("marketplaceSource") or "").lower() == "bo":
        return f"https://www.fanaticscollect.com/buy-now/{uid}"
    if at in ("WEEKLY", "PREMIER"):
        return f"https://www.fanaticscollect.com/{at.lower()}/{uid}"
    return None


class FanaticsAdapter(Adapter):
    source = "fanatics"
    base = "https://sales-history.fanaticscollect.com"
    # Fanatics rate-limits bursts (a home connection gets 403s after ~25 quick pages) and
    # refuses cloud IPs outright. So: recent sales only, a few pages, pauses, and the
    # whole pass stops at the first refusal — the next run (6h later) picks up.
    MAX_PAGES = int(os.environ.get("FANATICS_PAGES", "3"))
    DAYS = int(os.environ.get("FANATICS_DAYS", "45"))
    PAUSE = float(os.environ.get("FANATICS_PAUSE", "2.5"))
    blocked = False

    # Public sold-history REST API (no auth). Spring/HAL pagination. Settled, PAID
    # sales across all markets — the sold-comp analogue to GoldinAdapter's sold pass.
    # Live weekly-auction bids are NOT ingested here (those live on the marketplace
    # GraphQL and are exactly the "current bid, not final" noise we don't want).
    SALES_API = "https://sales-history-api.services.fanaticscollect.com/api/v1/pub/sales"
    _TZ = {"PDT": -7, "PST": -8, "EDT": -4, "EST": -5, "UTC": 0, "GMT": 0}

    def _parse_sold(self, s):
        """'2026-07-21T14:32:25.000 PDT' -> 'YYYY-MM-DD' (Pacific → UTC date)."""
        if not s:
            return None
        m = re.match(r"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d+)?\s*([A-Z]{2,4})?$", s.strip())
        if not m:
            return None
        try:
            naive = dt.datetime.strptime(m.group(1), "%Y-%m-%dT%H:%M:%S")
        except ValueError:
            return None
        off = self._TZ.get(m.group(2) or "UTC", 0)
        return (naive - dt.timedelta(hours=off)).replace(tzinfo=dt.timezone.utc).date().isoformat()

    def _price(self, rec):
        try:
            return float(rec.get("purchasePrice"))     # already USD; build_sale() runs to_usd
        except (TypeError, ValueError):
            return None

    def _image(self, rec):
        return rec.get("mediumImage1") or rec.get("smallImage1") or rec.get("thumbnailImage1")

    def _url(self, rec):
        """The sale's own page, linked the way Fanatics' sales-history site links its rows:
        www.fanaticscollect.com/buy-now/<listingUuid> for marketplace sales (marketplaceSource 'bo'),
        /weekly/ or /premier/<listingUuid> for auctions -- each shows "SOLD <date> $<price>".
        sales-history.fanaticscollect.com/item/<uuid> (used until Dec 2026) now 404s. Legacy PWCC-era
        FIXED / MONTHLY / FLASH listings have no page left: None (the site then links nothing)."""
        return fanatics_url(rec)

    def _sale_type(self, rec):
        # FIXED = buy_now ; WEEKLY/PREMIER = auction (mirrors Goldin's Fixed_Price mapping)
        return "buy_now" if (rec.get("auctionType") or "").upper() == "FIXED" else "auction"

    def _api_grade(self, rec):
        svc = (rec.get("gradingService") or "").strip()
        g = rec.get("grade")
        title = rec.get("title") or ""
        if svc and re.search(r"\b" + re.escape(svc) + r"\s+(AUTH|AUTHENTIC)\b", title, re.I):
            return f"{svc} Auth"
        if svc and g not in (None, "", 0):
            gtxt = ("%g" % g) if isinstance(g, (int, float)) else str(g)   # 0.5 = CGC Authentic
            return f"{svc} {gtxt}"
        return None

    def _query(self, driver: dict) -> str:
        # bare surname for the title= search (matches parse_title's surname aliases)
        for a in driver.get("aliases", []):
            if " " not in a:
                return a
        return driver.get("name") or driver.get("id", "")

    def search(self, driver: dict) -> list[Sale]:
        """Settled F1 sold comps for one driver from Fanatics' public sales-history
        API. Newest-first; each row routed through the shared build_sale() so
        exclusions, FX, dedup-flags and high-value review all apply — then tagged
        fanatics_sold, exactly like GoldinAdapter's sold pass tags goldin_sold."""
        q = self._query(driver)
        if not q or FanaticsAdapter.blocked:
            return []
        cutoff = (dt.date.today() - dt.timedelta(days=self.DAYS)).isoformat()

        sales, seen = [], set()
        for page in range(self.MAX_PAGES):   # newest first; stops at the date cutoff or the last page
            time.sleep(self.PAUSE)
            params = {"title": q, "sort": "soldDate,desc", "page": page, "size": 100}
            try:
                r = requests.get(self.SALES_API, params=params, headers={
                    "User-Agent": ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                                   "AppleWebKit/537.36 (KHTML, like Gecko) "
                                   "Chrome/126.0.0.0 Safari/537.36"),
                    "Accept": "application/json, text/plain, */*",
                    "Origin": "https://sales-history.fanaticscollect.com",
                    "Referer": "https://sales-history.fanaticscollect.com/",
                }, timeout=25)
                if r.status_code in (403, 429):
                    FanaticsAdapter.blocked = True
                    print(f"  [fanatics] refused ({r.status_code}) at {q} p{page} — stopping Fanatics for this run",
                          file=sys.stderr)
                    break
                r.raise_for_status()
                data = r.json()
            except Exception as e:
                print(f"  [fanatics] {q} p{page}: {e}", file=sys.stderr)
                break

            recs = (data.get("_embedded") or {}).get("SalesRecords") or []
            if not recs:
                break
            older = False

            for rec in recs:
                if (rec.get("paymentStatus") or "").lower() != "paid":
                    continue
                sid = rec.get("id")
                if not sid or sid in seen:
                    continue
                price = self._price(rec)
                if price is None:
                    continue
                sold = self._parse_sold(rec.get("soldDate"))
                if sold and sold < cutoff:
                    older = True
                    continue

                s = build_sale(
                    self.source, sid, self._url(rec), (rec.get("title") or "").strip(),
                    price=price, currency="USD",
                    sale_date=sold,
                    sale_type=self._sale_type(rec), bids=None,
                    image_url=self._image(rec))

                if not s or s.driver_id != driver["id"]:   # same strict check Goldin uses
                    continue
                ag = self._api_grade(rec)                    # API grade beats title-parsed
                if ag:
                    s.grade = ag
                s.flags.append("fanatics_sold")             # settled comp (mirrors goldin_sold)
                seen.add(sid)
                sales.append(s)

            if older or not (data.get("_links") or {}).get("next"):
                break

        print(f"  [fanatics] {q}: {len(sales)} sold comps", file=sys.stderr)
        return sales

    def robots_ok(self, path: str, ignore_robots: bool = False) -> bool:
        # Ingestion uses the PUBLIC JSON API on a separate host
        # (sales-history-api.services.fanaticscollect.com/api/v1/pub/), not a
        # crawl of the sales-history website that robots.txt governs.
        return True
        
def _ebay_img(u):
    """Browse returns a 225 px thumbnail; eBay serves the same photo at other sizes by name."""
    if not u:
        return None
    u = u.replace("/thumbs/images/", "/images/")
    return re.sub(r"/s-l\d+\.(jpg|jpeg|png|webp)\b", r"/s-l500.\1", u)


# eBay lists ~1,600 F1 auctions at a time and 78% sit under $10 with no bids yet. Keep an auction once
# it has real competition (3+ bids) or real money that someone has actually bid ($25+ with a bid). An
# unbid "current bid" is only the seller's starting price. Quieter auctions are picked up later if they heat up.
EBAY_MIN_BID, EBAY_MIN_BIDS = 25, 3
# Read every auction a driver has, 200 per page (Verstappen alone runs ~870; ~130 calls a run for all 93).
EBAY_PAGE, EBAY_MAX_PER_DRIVER = 200, 2000


class EbayBrowseAdapter(Adapter):
    """eBay ACTIVE listings via the official Browse API (OAuth, JSON) — free and
    ToS-clean, unlike scraping search HTML. Browse returns *active* listings
    (asking / current-bid prices, NOT settled sold comps), so results are flagged
    `live_auction` and surface in the Live tab alongside Goldin's live lots for
    every driver. Sold comps would need eBay's Marketplace Insights API.

    Setup: create a free app at developer.ebay.com and set two env/secrets:
        EBAY_CLIENT_ID, EBAY_CLIENT_SECRET   (production keys)
    """
    source = "ebay"
    base = "https://www.ebay.com"
    OAUTH = "https://api.ebay.com/identity/v1/oauth2/token"
    SEARCH = "https://api.ebay.com/buy/browse/v1/item_summary/search"
    _token = None
    _failed = False

    def token(self):
        if self._token:
            return self._token
        if self._failed:          # one failed login per run is enough to report; don't retry for every driver
            return None
        cid = os.environ.get("EBAY_CLIENT_ID"); sec = os.environ.get("EBAY_CLIENT_SECRET")
        if not (cid and sec):
            print("  [ebay] EBAY_CLIENT_ID / EBAY_CLIENT_SECRET not set — skipping eBay.")
            return None
        import base64
        basic = base64.b64encode(f"{cid}:{sec}".encode()).decode()
        try:
            r = requests.post(self.OAUTH, timeout=25,
                headers={"Authorization": "Basic " + basic,
                         "Content-Type": "application/x-www-form-urlencoded"},
                data={"grant_type": "client_credentials",
                      "scope": "https://api.ebay.com/oauth/api_scope"})
            j = r.json()
        except Exception as e:
            print(f"  [ebay] oauth error: {str(e)[:120]}"); return None
        self._token = j.get("access_token")
        if not self._token:
            self._failed = True
            print(f"  [ebay] oauth FAILED HTTP{r.status_code}: {str(j)[:200]}")
            # describe the two credentials without revealing them: length, stray whitespace, and
            # eBay's production / sandbox markers (production App IDs contain -PRD-, Cert IDs start PRD-)
            def shape(v):
                return (f"len={len(v)} whitespace={'yes' if v != v.strip() or any(c.isspace() for c in v) else 'no'} "
                        f"production={'yes' if 'PRD' in v else 'no'} sandbox={'yes' if 'SBX' in v else 'no'}")
            print(f"  [ebay] EBAY_CLIENT_ID: {shape(cid)}")
            print(f"  [ebay] EBAY_CLIENT_SECRET: {shape(sec)}")
        return self._token

    def search(self, driver: dict) -> list[Sale]:
        tok = self.token()
        if not tok:
            return []
        # Card singles (261328), auctions only -- Buy It Now listings aren't auctions and have no
        # real close -- soonest-ending first. Sellers write "F1" far more often than "Formula 1",
        # and juniors' cards say F2/F3: match any of them alongside the driver's name.
        params = {"q": f"{driver['aliases'][0]} (f1, formula, f2, f3)", "category_ids": "261328",
                  "filter": "buyingOptions:{AUCTION}", "sort": "endingSoonest", "limit": EBAY_PAGE}
        items = []
        for offset in range(0, EBAY_MAX_PER_DRIVER, EBAY_PAGE):
            params["offset"] = offset
            try:
                r = requests.get(self.SEARCH, timeout=25, params=params,
                    headers={"Authorization": "Bearer " + tok,
                             "X-EBAY-C-MARKETPLACE-ID": "EBAY_US",
                             "Accept": "application/json"})
                j = r.json()
            except Exception as e:
                print(f"  [ebay] search error {driver['id']} (offset {offset}): {str(e)[:120]}"); break
            page = (j or {}).get("itemSummaries") or []
            if not page and offset == 0:
                warn = j.get("warnings") or j.get("errors")
                if warn:
                    print(f"  [ebay] {driver['id']}: 0 items — {str(warn)[:160]}")
            items += page
            if len(page) < EBAY_PAGE:
                break
            time.sleep(0.4)
        sales = []
        for it in items:
            opts = it.get("buyingOptions") or []
            is_auction = "AUCTION" in opts
            pobj = (it.get("currentBidPrice") if (is_auction and it.get("currentBidPrice"))
                    else it.get("price"))
            price, cur = None, "USD"
            if pobj:
                try: price, cur = float(pobj.get("value")), (pobj.get("currency") or "USD")
                except Exception: price = None
            legacy = it.get("legacyItemId")
            s = build_sale(self.source,
                           it.get("itemId") or legacy or "",
                           (f"{self.base}/itm/{legacy}" if legacy else (it.get("itemWebUrl") or "").split("?")[0]),
                           it.get("title"), price, cur,
                           sale_date=(it.get("itemEndDate") or "")[:10] or None,
                           ends_at=(it.get("itemEndDate") or None),
                           sale_type=("auction" if is_auction else "buy_now"),
                           bids=(it.get("bidCount") if is_auction else None),
                           image_url=_ebay_img((it.get("image") or {}).get("imageUrl")))
            if s:
                if s.status != "rejected":
                    if (s.bids or 0) < EBAY_MIN_BIDS and ((s.bids or 0) < 1 or (s.price_usd or 0) < EBAY_MIN_BID):
                        continue                     # not notable yet (see EBAY_MIN_BID)
                    s.flags.append("live_auction")   # active listing, not a settled comp
                sales.append(s)
        return sales


ADAPTERS = [GoldinAdapter(), EbayBrowseAdapter(), FanaticsAdapter()]   # FanaticsAdapter() next, same shape


# ----------------------------------------------------------------------------
# SUPABASE WRITE
# ----------------------------------------------------------------------------
# Columns an upsert may overwrite on a row that already exists. `status` is left
# out on purpose: merge-duplicates rewrites every column it is sent, so sending
# status='pending' silently un-approved (and un-rejected) every sale the radar saw
# again — about 160 approvals were lost that way on Dec 15, 2026, and likely many
# more before. New rows still start 'pending' from the column default.
UPSERT_SKIP = {"status"}

def upsert_endpoint(url: str, keys) -> str:
    cols = ",".join(k for k in keys if k not in UPSERT_SKIP)
    return f"{url}/rest/v1/f1_sales?on_conflict=source,source_item_id&columns={cols}"

def upsert(sales: list[Sale]):
    url = os.environ.get("SUPABASE_URL"); key = os.environ.get("SUPABASE_SERVICE_KEY")
    if not (url and key):
        print("  [supabase] SUPABASE_URL / SUPABASE_SERVICE_KEY not set — skipping write.")
        return
    if not sales:
        print("  [supabase] nothing to upsert"); return
    endpoint = upsert_endpoint(url, asdict(sales[0]).keys())
    headers = {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json",
               "Prefer": "resolution=merge-duplicates,return=minimal"}
    payload = [asdict(s) for s in sales]
    r = requests.post(endpoint, headers=headers, data=json.dumps(payload), timeout=30)
    print(f"  [supabase] upsert {len(payload)} rows -> HTTP {r.status_code}")
    if r.status_code >= 300: print("   ", r.text[:400])


# ----------------------------------------------------------------------------
# WATCH-AND-CAPTURE — when a tracked live auction closes, record its final price
#   from Goldin's own sold search (see finalize_closed for the history).
# ----------------------------------------------------------------------------
FINALIZE_PER_RUN = 300   # keeps a backlog catch-up well inside the job's 25-min limit

def _sold_keyword(title: str) -> str:
    """Goldin's keyword search chokes on grading boilerplate and punctuation; the
    card part of the title alone finds the lot (verified on 11/11 stuck lots)."""
    t = re.sub(r"\s+-\s+(PSA|SGC|BGS|CGC|TAG|HGA)\b.*$", "", title or "")
    return re.sub(r"[()#/,]", " ", t).strip()

def _final_from_sold_search(slug: str, title: str, driver_id: str):
    """C: find the closed lot in Goldin's own SOLD search (the same lots_v2 query the
    sold pass uses) and return (lot, method). Title first — precise, one page; then
    the driver's alias, paged, for titles the keyword search won't match."""
    ad = GoldinAdapter()
    def look(keyword, sold, pages):
        for page in range(pages):
            search = {"keyword": keyword, "size": 80, "from": page * 80, "hasAnalyticsConsent": False,
                      "queryType": "Highest_Bids" if sold else "Featured"}
            if sold: search["show_only"] = "Sold"
            try:
                r = requests.post(ad.LOTS_API, json={"search": search}, timeout=20,
                                  headers={"User-Agent": UA, "Content-Type": "application/json",
                                           "Origin": ad.base, "Referer": ad.base + "/"})
                lots = ((r.json() or {}).get("searchalgolia") or {}).get("lots") or []
            except Exception:
                return None
            hit = next((l for l in lots if l.get("meta_slug") == slug), None)
            if hit or len(lots) < 80: return hit
        return None
    kw = _sold_keyword(title)
    short = re.sub(r"[()#/,]", " ", (title or "").split(" - ")[0]).strip()   # e.g. "... - Driver Number - PSA 9"
    for k in dict.fromkeys(x for x in (kw, short) if x):
        hit = look(k, True, 1)
        if hit: return hit, "sold-title"
    d = next((x for x in DRIVERS if x["id"] == driver_id), None)
    if d:
        hit = look(d["aliases"][0], True, 5)
        if hit: return hit, "sold-driver"
    if kw:                       # not in SOLD: passed / unsold / still running?
        hit = look(kw, False, 1)
        if hit: return hit, "any-title"
    return None, None

def _ebay_counts(ad, tok, q):
    """eBay's listing count for a search in Trading Card Singles, split by buying option (one Browse call)."""
    try:
        r = requests.get(ad.SEARCH, timeout=25, params={"q": q, "category_ids": "261328", "limit": 1,
                         "fieldgroups": "BUYING_OPTION_REFINEMENTS"},
                         headers={"Authorization": "Bearer " + tok, "X-EBAY-C-MARKETPLACE-ID": "EBAY_US"})
        r.raise_for_status()
        j = r.json()
    except Exception as e:
        return 0, {}, str(e)[:80]
    dist = {x.get("buyingOption"): x.get("matchCount") for x in ((j.get("refinement") or {}).get("buyingOptionDistributions") or [])}
    return j.get("total") or 0, dist, None


def ebay_supply_rows(ad, tok):
    """(driver_id, listings, auctions, Buy It Now, error) for every driver: one call each, ~93 a day."""
    rows = []
    for d in DRIVERS:
        t, ds, err = _ebay_counts(ad, tok, f"{d['aliases'][0]} (f1, formula, f2, f3)")
        rows.append((d["id"], t, ds.get("AUCTION", 0), ds.get("FIXED_PRICE", 0), err))
        time.sleep(0.4)
    return rows


def ebay_census():
    """How many F1 card listings eBay has right now, by buying option — overall and per driver.
    Read-only: one Browse call per driver (limit=1 plus buying-option counts); nothing is saved."""
    ad = next(a for a in ADAPTERS if a.source == "ebay")
    tok = ad.token()
    if not tok:
        return
    tot, dist, err = _ebay_counts(ad, tok, "(f1, formula, f2, f3)")
    print(f"[census] every F1/Formula/F2/F3 card single on eBay US: {tot:,} listings | by buying option: {dist} {err or ''}")
    rows = ebay_supply_rows(ad, tok)
    for r in rows:
        if r[4]:
            print(f"[census] {r[0]}: error {r[4]}")
    print(f"[census] summed over the 93 drivers (a card naming two drivers counts twice): "
          f"{sum(r[1] for r in rows):,} listings, {sum(r[2] for r in rows):,} auctions, {sum(r[3] for r in rows):,} fixed price")
    over50 = [r for r in rows if r[2] > 50]
    print(f"[census] drivers with more than 50 auctions (beyond what each run sees): {len(over50)}, "
          f"auctions past the 50: {sum(r[2] - 50 for r in over50):,}")
    for r in sorted(rows, key=lambda r: -r[1])[:15]:
        print(f"[census]   {r[0]:<12} {r[1]:>6,} total | {r[2]:>5,} auctions | {r[3]:>6,} fixed price")
    jr = [r for r in rows if r[0] in JUNIOR_IDS]
    print(f"[census] juniors: {sum(r[1] for r in jr):,} listings ({sum(r[2] for r in jr):,} auctions, {sum(r[3] for r in jr):,} fixed price)")


def record_supply():
    """Once per UTC day: each driver's eBay listing count (total, auctions, Buy It Now), saved to
    f1_ebay_supply so driver boards can show supply and how it moved over the week. Skipped when
    today's counts exist; not saved when many searches fail, so a bad run never looks like a drop."""
    url = os.environ.get("SUPABASE_URL"); key = os.environ.get("SUPABASE_SERVICE_KEY")
    if not (url and key):
        return
    today = dt.datetime.now(dt.timezone.utc).date().isoformat()
    h = {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    try:
        r = requests.get(f"{url}/rest/v1/f1_ebay_supply?day=eq.{today}&select=driver_id&limit=1", headers=h, timeout=20)
        r.raise_for_status()
        if r.json():
            print(f"  [ebay] supply already counted for {today}")
            return
    except Exception as e:
        print(f"  [ebay] supply check: {e}", file=sys.stderr)
        return
    ad = next(a for a in ADAPTERS if a.source == "ebay")
    tok = ad.token()
    if not tok:
        return
    rows = ebay_supply_rows(ad, tok)
    good = [r for r in rows if not r[4]]
    if len(good) < 0.9 * len(rows):
        print(f"  [ebay] supply: {len(rows) - len(good)} of {len(rows)} searches failed; not saving today", file=sys.stderr)
        return
    body = [{"day": today, "driver_id": d, "total": t, "auctions": a, "fixed_price": f} for d, t, a, f, _ in good]
    try:
        r = requests.post(f"{url}/rest/v1/f1_ebay_supply?on_conflict=day,driver_id", json=body,
                          headers={**h, "Prefer": "resolution=merge-duplicates"}, timeout=30)
        r.raise_for_status()
        print(f"  [ebay] supply saved for {today}: {len(body)} drivers, {sum(x['total'] for x in body):,} listings")
    except Exception as e:
        print(f"  [ebay] supply save: {e}", file=sys.stderr)


def retire_ended_ebay():
    """eBay live listings come from the Browse API, which only sees active items: once one
    ends there is no final price to fetch. A day past its end date, a still-pending eBay
    listing is rejected so it doesn't sit in the moderation queue as an unfinishable lot."""
    url = os.environ.get("SUPABASE_URL"); key = os.environ.get("SUPABASE_SERVICE_KEY")
    if not (url and key):
        return
    cutoff = (dt.date.today() - dt.timedelta(days=1)).isoformat()
    h = {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json",
         "Prefer": "return=representation"}
    q = (f"{url}/rest/v1/f1_sales?source=eq.ebay&status=eq.pending&flags=cs.%7Blive_auction%7D"
         f"&sale_date=lt.{cutoff}&select=id")
    try:
        r = requests.patch(q, json={"status": "rejected"}, headers=h, timeout=30)
        r.raise_for_status()
        print(f"  [ebay] retired {len(r.json())} ended listing(s) from the queue")
    except Exception as e:
        print(f"  [ebay] retire ended listings: {e}", file=sys.stderr)


def finalize_closed():
    """Find live_auction rows whose end date has passed and record the real result
    from Goldin's sold search. Sold -> final price, live flag dropped, tagged
    goldin_sold like the sold pass. Closed without a sale -> pending rows are
    rejected (approved rows are never touched beyond the price/flags). Still open
    (end extended) -> left alone. Not in the sold search at all -> retried each run
    for a week, then pending rows are rejected as no_result_found: Goldin's search
    lists live and sold lots only, so a lot that passed unsold or was withdrawn
    simply vanishes, and its last-seen bid was never a comp.

    History: until Dec 2026 this read the item page (B) and the 'Featured' search
    (A). Neither ever returns a closed lot's price, so every ended auction kept its
    live flag and its last-seen bid — 584 lots by Dec 15, 2026."""
    url = os.environ.get("SUPABASE_URL"); key = os.environ.get("SUPABASE_SERVICE_KEY")
    if not (url and key): return
    headers = {"apikey": key, "Authorization": f"Bearer {key}"}
    today = dt.date.today().isoformat()
    sel = "source_item_id,title,driver_id,price_usd,flags,sale_date,status"
    q = (f"{url}/rest/v1/f1_sales?source=eq.goldin&flags=cs.%7Blive_auction%7D"
         f"&sale_date=lt.{today}&select={sel}&order=sale_date.desc&limit={FINALIZE_PER_RUN}")
    try:
        rows = requests.get(q, headers=headers, timeout=30).json()
    except Exception as e:
        print(f"  [finalize] read error: {str(e)[:80]}"); return
    if not isinstance(rows, list) or not rows:
        print("  [finalize] no closed live auctions yet"); return
    print(f"  [finalize] {len(rows)} closed auctions to finalize (cap {FINALIZE_PER_RUN}/run)")
    tally = {"sold": 0, "unsold": 0, "open": 0, "miss": 0, "gave_up": 0}
    give_up_before = (dt.date.today() - dt.timedelta(days=7)).isoformat()
    for row in rows:
        slug = row["source_item_id"]
        lot, method = _final_from_sold_search(slug, row.get("title"), row.get("driver_id"))
        time.sleep(0.4)   # polite
        keep = [f for f in (row.get("flags") or []) if f != "live_auction" and not f.startswith("finalized:")]
        if not lot:
            if (row.get("sale_date") or today) < give_up_before and row.get("status") == "pending":
                tally["gave_up"] += 1
                _patch_goldin(url, headers, slug, {"status": "rejected",
                              "flags": sorted(set(keep + ["no_result_found"]))})
            else:
                tally["miss"] += 1
            continue
        status = (lot.get("status") or "")
        if status == "Completed_Sold" and lot.get("current_price") is not None:
            price = float(lot["current_price"])
            # what the buyer paid: the lot's premium, else the one the live sighting recorded
            bp = lot.get("buyer_premium") or next((f.split(":", 1)[1] for f in keep if f.startswith("buyer_premium:")), None)
            paid = paid_price(price, bp, lot.get("end_timestamp") or row.get("sale_date"), lot.get("auction_type") == "Fixed_Price")
            patch = {"price_usd": paid if paid is not None else round(price), "price_original": price, "sale_type": "auction",
                     "flags": sorted(set(keep + ["goldin_sold", f"finalized:{method}"] + (["price:with_premium"] if paid is not None else [])))}
            if lot.get("number_of_bids"): patch["bids"] = int(lot["number_of_bids"])
            if lot.get("end_timestamp"):
                patch["sale_date"] = lot["end_timestamp"][:10]; patch["ends_at"] = lot["end_timestamp"]
            tally["sold"] += 1
        elif status.startswith("Completed"):
            patch = {"flags": sorted(set(keep + ["unsold", f"finalized:{method}"]))}
            if row.get("status") == "pending": patch["status"] = "rejected"
            tally["unsold"] += 1
        else:
            tally["open"] += 1; continue          # extended / still running
        _patch_goldin(url, headers, slug, patch)
    print(f"  [finalize] sold: {tally['sold']}, closed unsold: {tally['unsold']}, "
          f"still open: {tally['open']}, not found yet: {tally['miss']}, "
          f"rejected after a week unfound: {tally['gave_up']}")

def _patch_goldin(url, headers, slug, patch):
    try:
        requests.patch(
            f"{url}/rest/v1/f1_sales?source=eq.goldin&source_item_id=eq.{slug}",
            headers={**headers, "Content-Type": "application/json", "Prefer": "return=minimal"},
            data=json.dumps(patch), timeout=20)
    except Exception:
        pass


def run(dry: bool, ignore_robots: bool, only: Optional[set] = None):
    all_sales: list[Sale] = []
    on_actions = os.environ.get("GITHUB_ACTIONS") == "true"
    adapters = [ad for ad in ADAPTERS if not only or ad.source in only]
    for ad in adapters:
        # Fanatics answers home connections but refuses GitHub's servers (403 on every request
        # since at least Dec 2026). The Mac job (tools/fanatics_local.sh) runs it with --only fanatics.
        if ad.source == "fanatics" and on_actions and not only:
            print("  [fanatics] skipped on GitHub Actions — Fanatics blocks cloud IPs; the Mac job covers it.")
            continue
        if not ad.robots_ok("/", ignore_robots):
            print(f"  [{ad.source}] robots.txt disallows — set --ignore-robots only if you have permission.")
            continue
        for d in DRIVERS:
            try:
                got = ad.search(d)
                kept = sum(s.status != "rejected" for s in got)
                print(f"  [{ad.source}] {d['id']}: {len(got)} sales" + (f" ({kept} kept)" if kept != len(got) else ""))
                all_sales.extend(got); time.sleep(1.5)   # polite
            except Exception as e:
                print(f"  [{ad.source}] {d['id']} ERROR: {e}", file=sys.stderr)
    clean = dedup([s for s in all_sales if s.status != "rejected"])
    print(f"\nTotal: {len(all_sales)} raw -> {len(clean)} after dedup")
    if dry:
        for s in sorted(clean, key=lambda x: -(x.price_usd or 0))[:15]:
            print(f"  ${s.price_usd or 0:>8,.0f}  {s.driver_id or '?':12} {s.grade:7} {s.title[:48]}")
        eb = [s for s in clean if s.source == "ebay"]
        if eb:
            now = dt.datetime.now(dt.timezone.utc)
            def hrs(s):
                try: return (dt.datetime.fromisoformat(s.ends_at.replace("Z", "+00:00")) - now).total_seconds() / 3600
                except Exception: return None
            buckets = [(0, 10), (10, 25), (25, 50), (50, 100), (100, 250), (250, 1000), (1000, 10**9)]
            print(f"\neBay live listings: {len(eb)}")
            print("  current bid: " + ", ".join(f"${lo}-{hi if hi < 10**9 else ''}: {sum(lo <= (s.price_usd or 0) < hi for s in eb)}" for lo, hi in buckets))
            print(f"  with at least one bid: {sum((s.bids or 0) >= 1 for s in eb)} | 3+ bids: {sum((s.bids or 0) >= 3 for s in eb)}")
            h = [hrs(s) for s in eb]
            print(f"  ending within 6h: {sum(x is not None and x <= 6 for x in h)} | 24h: {sum(x is not None and x <= 24 for x in h)} | 72h: {sum(x is not None and x <= 72 for x in h)}")
            print(f"  bid >= $25 or 3+ bids: {sum((s.price_usd or 0) >= 25 or (s.bids or 0) >= 3 for s in eb)}")
        rej = [s for s in all_sales if s.status == "rejected"]
        if rej:
            print(f"\nRejected: {len(rej)} (sample)")
            for s in rej[:12]:
                print(f"  {','.join(f for f in s.flags if not f.startswith('buyer_premium'))[:28]:28} {s.title[:70]}")
    else:
        upsert(clean)
        if any(ad.source == "goldin" for ad in adapters):
            finalize_closed()
        if any(ad.source == "ebay" for ad in adapters):
            retire_ended_ebay()
            record_supply()


# ----------------------------------------------------------------------------
# CLOSING — frequent, focused refresh around Goldin's close (lots end together at
# 03:00 UTC / 7 PM Pacific, later under extended bidding). Run every ~10 minutes by
# .github/workflows/closing.yml. Only drivers with a Goldin lot closing within
# `window` minutes (or closed in the last `lookback`) are re-searched; the live pass
# refreshes bid / bids / ends_at, the sold pass records final prices right after the close.
# Statuses are never touched (upsert leaves status alone).
# ----------------------------------------------------------------------------
def closing_run(window: int = 150, lookback: int = 90, dry: bool = False):
    from urllib.parse import quote
    url = os.environ.get("SUPABASE_URL"); key = os.environ.get("SUPABASE_SERVICE_KEY")
    if not url or not key:
        print("  [closing] SUPABASE_URL / SUPABASE_SERVICE_KEY not set — nothing to check.")
        return
    now = dt.datetime.now(dt.timezone.utc)
    t0 = (now - dt.timedelta(minutes=lookback)).isoformat(timespec="seconds")
    t1 = (now + dt.timedelta(minutes=window)).isoformat(timespec="seconds")
    q = (f"{url.rstrip('/')}/rest/v1/f1_sales?select=driver_id,ends_at&source=eq.goldin"
         f"&flags=cs.%7Blive_auction%7D&ends_at=gte.{quote(t0)}&ends_at=lte.{quote(t1)}")
    try:
        rows = requests.get(q, headers={"apikey": key, "Authorization": f"Bearer {key}"}, timeout=30).json()
    except Exception as e:
        print(f"  [closing] supabase error: {e}"); return
    if not isinstance(rows, list):
        print(f"  [closing] unexpected response: {str(rows)[:160]}"); return
    ids = {r.get("driver_id") for r in rows if r.get("driver_id")}
    print(f"  [closing] {len(rows)} Goldin lots closing {t0[11:16]}–{t1[11:16]} UTC across {len(ids)} driver(s): {', '.join(sorted(ids)) or 'none'}")
    if not ids:
        return
    goldin = next(ad for ad in ADAPTERS if ad.source == "goldin")
    sales: list[Sale] = []
    for d in DRIVERS:
        if d["id"] not in ids:
            continue
        try:
            got = goldin.search(d)
            print(f"  [closing] {d['id']}: {len(got)} lots ({sum('live_auction' in s.flags for s in got)} live)")
            sales.extend(got); time.sleep(1.5)
        except Exception as e:
            print(f"  [closing] {d['id']} ERROR: {e}", file=sys.stderr)
    clean = dedup([s for s in sales if s.status != "rejected"])
    if dry:
        for s in sorted(clean, key=lambda x: x.ends_at or "")[:15]:
            print(f"  {('LIVE ' if 'live_auction' in s.flags else 'SOLD ')}${s.price_usd or 0:>9,.0f}  {s.driver_id:12} {(s.ends_at or '')[:16]}  {s.title[:44]}")
    else:
        upsert(clean)


# ----------------------------------------------------------------------------
# SELFTEST — proves parser/cleaning/dedup without any network.
# ----------------------------------------------------------------------------
def selftest():
    cases = [
        ("2025 Topps Chrome F1 Sapphire Edition Red #8 Kimi Antonelli Rookie Card (#3/5) - PSA GEM MT 10 - Pop 2",
         79300, "USD", dict(driver_id="antonelli", set_name="Chrome Sapphire", serial="3/5", grade="PSA 10", is_rookie=True)),
        ("2020 Topps Chrome F1 Superfractor #1 Lewis Hamilton 1/1 PSA NM 7",
         900000, "USD", dict(driver_id="hamilton", parallel="SuperFractor", serial="1/1", is_one_of_one=True)),
        ("2025 Dynasty F1 Racing Glove Jumbo Patch Auto #AFJPV-AAN Antonelli 1/1",
         201910, "USD", dict(driver_id="antonelli", set_name="Dynasty", is_one_of_one=True)),
        ("Lot of 25 Formula 1 base cards Verstappen Norris",  500, "USD", "EXCLUDED"),
        ("2024 F1 Ocon Racing Glove Relic AUD listing", 1500, "AUD", dict(driver_id="ocon" if "ocon" in ALIAS_TO_DRIVER else None)),
        ("Topps 2026 Chrome F2 Alexander Dunne Rodin Motorsport Auto CAC-AD 1/5", 300, "USD", dict(driver_id="dunne", status="pending")),
        ("2025 Topps Chrome Formula 1 F1 Lance Stroll #HLX-14 Hobby Case Hit SSP", 40, "USD", dict(driver_id="stroll", status="pending")),
        ("2012 Bowman Carlos Perez Prospect Auto #BPA-CP F3 Combined Shipping!", 20, "USD", "EXCLUDED"),
        ("Topps 2026 Topps Chrome 1st Bowman Pedro Clerot Rodin Motorsport F3 #6", 15, "USD", dict(driver_id="clerot", status="pending")),
        ("ALEX ALBON 2026 TOPPS FINEST FORMULA FINEST SPEED SP #FS-5 WILLIAMS", 40, "USD", dict(driver_id="albon", status="pending")),
        ("Sergio Perez2024 Topps Paddock Pass Formula 1 - Close Ups #52 Red Foil", 30, "USD", dict(driver_id="perez", status="pending")),
    ]
    ok = True
    print("SELFTEST — parser / cleaning / currency\n" + "-"*60)
    built = []
    for i, (title, price, cur, expect) in enumerate(cases, 1):
        s = build_sale("test", f"t{i}", "http://x/"+str(i), title, price, cur,
                       sale_date="2026-06-25", sale_type="auction")
        built.append(s)
        if expect == "EXCLUDED":
            passed = s.status == "rejected"
            print(f"{'PASS' if passed else 'FAIL'}  [{i}] excluded lot -> status={s.status}")
            ok &= passed; continue
        checks = []
        for k, v in expect.items():
            got = getattr(s, k)
            checks.append((k, got, v, got == v))
        usd = s.price_usd
        allpass = all(c[3] for c in checks)
        ok &= allpass
        print(f"{'PASS' if allpass else 'FAIL'}  [{i}] {s.driver_id or '?':10} ${usd:>8,} {s.grade:7} ser={s.serial}")
        for k, got, want, p in checks:
            if not p: print(f"        - {k}: got {got!r} want {want!r}")
    # currency check
    aud = next(s for s in built if s.currency == "AUD")
    cexp = round(1500*FX_USD['AUD'])
    cpass = aud.price_usd == cexp
    ok &= cpass
    print(f"{'PASS' if cpass else 'FAIL'}  [fx] AUD 1500 -> ${aud.price_usd} (want ${cexp})")
    # dedup check: same cert, two prices -> keep higher
    a = build_sale("test","d1","u1","2025 Chrome Sapphire Red #8 Antonelli RC 3/5 PSA 10 cert 160002312", 60000)
    b = build_sale("test","d2","u2","2025 Chrome Sapphire Red #8 Antonelli RC 3/5 PSA 10 cert 160002312", 79300)
    dd = dedup([a, b])
    dpass = len(dd) == 1 and dd[0].price_usd == 79300
    ok &= dpass
    print(f"{'PASS' if dpass else 'FAIL'}  [dedup] same cert kept higher -> {len(dd)} row @ ${dd[0].price_usd:,}")
    # different cards that share driver / set / parallel / grade are NOT duplicates (the old coarse key merged these)
    c1 = build_sale("test", "x1", "u", "2020 Topps Chrome F1 Refractor #1 Lewis Hamilton", 400, sale_date="2026-07-01")
    c2 = build_sale("test", "x2", "u", "2024 Topps Chrome F1 Refractor #44 Lewis Hamilton", 90, sale_date="2026-07-02")
    dd2 = dedup([c1, c2])
    p2 = len(dd2) == 2
    ok &= p2
    print(f"{'PASS' if p2 else 'FAIL'}  [dedup] two different Hamilton Refractors both kept -> {len(dd2)} rows")
    # the same listing found twice (e.g. under two drivers' searches) is one
    r1 = build_sale("test", "same-id", "u", "2025 Topps Dynasty F1 Patch Auto #DAP-AAN Kimi Antonelli 3/5", 9000)
    r2 = build_sale("test", "same-id", "u", "2025 Topps Dynasty F1 Patch Auto #DAP-AAN Kimi Antonelli 3/5", 9000)
    p3 = len(dedup([r1, r2])) == 1
    ok &= p3
    print(f"{'PASS' if p3 else 'FAIL'}  [dedup] same listing found twice -> 1 row")
    # the same cert selling again two months later is a resale, not a duplicate
    s1 = build_sale("test", "y1", "u", "2025 Chrome Sapphire Red #8 Antonelli RC 3/5 PSA 10 cert 160002312", 60000, sale_date="2026-07-01")
    s2 = build_sale("test", "y2", "u", "2025 Chrome Sapphire Red #8 Antonelli RC 3/5 PSA 10 cert 160002312", 79300, sale_date="2026-09-01")
    p4 = len(dedup([s1, s2])) == 2
    ok &= p4
    print(f"{'PASS' if p4 else 'FAIL'}  [dedup] same cert resold two months later -> {len(dedup([s1, s2]))} rows")
    # Goldin JSON sniffing: nested backend payload -> lots -> normalized dicts
    mock = {"results": [{"hits": [
        {"objectID": "x1", "slug": "antonelli-sapphire",
         "title": "2025 Topps Chrome F1 Sapphire Red #8 Kimi Antonelli RC (#3/5) - PSA GEM MT 10",
         "soldPrice": 79300, "endDate": "2026-06-25T20:27:24Z", "bidCount": 50,
         "image": "https://cdn/x/a.jpg", "currency": "USD"},
        {"objectID": "x2",
         "name": "2020 Topps Chrome F1 Superfractor #1 Lewis Hamilton 1/1 PSA 7",
         "currentBid": 900000, "soldAt": "2022-04-30", "images": ["https://cdn/x/h.jpg"]},
        {"junk": "not a lot"},
    ]}]}
    lots = find_lot_array(mock)
    g1 = len(lots) == 3  # the array is returned whole; non-lots dropped at normalize
    norm = [normalize_goldin_lot("https://goldin.co", l) for l in lots]
    norm = [n for n in norm if n]
    g2 = len(norm) == 2
    a = next((n for n in norm if "antonelli" in n["url"]), {})
    g3 = (a.get("price") == 79300.0 and a.get("sale_date") == "2026-06-25"
          and a.get("url") == "https://goldin.co/item/antonelli-sapphire"
          and a.get("image_url") == "https://cdn/x/a.jpg" and a.get("bids") == 50)
    h = next((n for n in norm if n["id"] == "x2"), {})
    g4 = (h.get("price") == 900000.0 and h.get("image_url") == "https://cdn/x/h.jpg"
          and h.get("url") == "https://goldin.co/item/x2")
    for label, cond in [("find_lot_array finds nested hits", g1),
                        ("normalize drops non-lots", g2),
                        ("antonelli lot fields", g3),
                        ("hamilton lot (name/currentBid/images[])", g4)]:
        ok &= cond
        print(f"{'PASS' if cond else 'FAIL'}  [goldin] {label}")
    # Map the REAL captured Goldin lot through _lot_to_item + build_sale
    real_lot = {"auction_type": "Weekly", "buyer_premium": 22.0, "current_price": 275.0,
                "end_timestamp": "2026-07-03T02:00:00Z",
                "lot_id": "202606-2222-0355-1ae3725c-94de-452c-ad7b-8277644099ae",
                "meta_slug": "2025-topps-chrome-helmet-collection-hc-1-kimi-antonelli-rookie-card-psgek50",
                "number_of_bids": 22.0, "primary_image_name": "5eccec1c-8d20-4188-9c5c-6966978423d0",
                "status": "Live",
                "title": "2025 Topps Chrome Helmet Collection #HC-1 Kimi Antonelli Rookie Card - PSA GEM MT 10"}
    it = GoldinAdapter()._lot_to_item(real_lot)
    l1 = (it and it["price"] == 275.0 and it["live"] is True and it["bids"] == 22
          and it["url"].endswith("/item/2025-topps-chrome-helmet-collection-hc-1-kimi-antonelli-rookie-card-psgek50")
          and it["sale_date"] == "2026-07-03" and it["ends_at"] == "2026-07-03T02:00:00Z"
          and it["image_url"] == "https://d2tt46f3mh26nl.cloudfront.net/public/Lots/202606-2222-0355-1ae3725c-94de-452c-ad7b-8277644099ae/5eccec1c-8d20-4188-9c5c-6966978423d0@1x")
    s = build_sale("goldin", it["id"], it["url"], it["title"], price=it["price"],
                   sale_date=it["sale_date"], sale_type=it["sale_type"], bids=it["bids"], ends_at=it["ends_at"])
    l2 = (s and s.driver_id == "antonelli" and s.is_rookie and s.set_name == "Topps Chrome"
          and s.price_usd == 275 and s.ends_at == "2026-07-03T02:00:00Z")
    # a photo PSA hosts: Goldin's primary_image_name is already the address, used as it is
    psa_lot = dict(real_lot, primary_image_name="https://d1htnxwo4o0jhw.cloudfront.net/cert/141765764/small/-iig0cg9LkiKve65oCt9ng.jpg")
    it2 = GoldinAdapter()._lot_to_item(psa_lot)
    l3 = bool(it2) and it2["image_url"] == "https://d1htnxwo4o0jhw.cloudfront.net/cert/141765764/small/-iig0cg9LkiKve65oCt9ng.jpg"
    for label, cond in [("_lot_to_item maps fields", bool(l1)),
                        ("build_sale matches driver/RC/set", bool(l2)),
                        ("a PSA-hosted photo keeps its own address", l3)]:
        ok &= cond
        print(f"{'PASS' if cond else 'FAIL'}  [goldin] {label}")
    # upsert must never send status: re-seeing an approved lot would un-approve it
    ep = upsert_endpoint("https://x", asdict(built[0]).keys())
    for label, cond in [("upsert leaves status alone", "columns=" in ep and "status" not in ep.split("columns=")[1].split(",")),
                        ("upsert still writes price + flags", all(c in ep.split("columns=")[1].split(",") for c in ("price_usd", "flags", "source_item_id")))]:
        ok &= cond
        print(f"{'PASS' if cond else 'FAIL'}  [upsert] {label}")
    # watch-and-capture: the sold-search keyword keeps the card, drops the grade
    k1 = _sold_keyword("2023 Topps Chrome F1 Autographs Red Refractor #CAC-CL Charles Leclerc Signed Card (#2/5) - PSA GEM MT 10 - Pop 2")
    k2 = _sold_keyword("2021 Max Verstappen Used Pirelli Soft Compound Tire - 25 x 24 x 14")
    for label, cond in [("sold keyword strips grading + punctuation",
                         k1 == "2023 Topps Chrome F1 Autographs Red Refractor  CAC-CL Charles Leclerc Signed Card   2 5"),
                        ("sold keyword keeps non-grade dashes", k2.startswith("2021 Max Verstappen Used Pirelli") and "25 x 24" in k2)]:
        ok &= cond
        print(f"{'PASS' if cond else 'FAIL'}  [watch] {label}")
    # non-cards stay out of the queue; real cards (incl. relic/helmet/box-topper wording) stay in
    junk = ["2021 Topps Chrome F1 Factory-Sealed Hobby Case (12 Boxes) - Possible Mick Schumacher and Yuki Tsunoda",
            "1977 Amada Formula 1 Racing Unopened Box (60 Packs) - Possible Mario Andretti, Niki Lauda Cards",
            "1994 SNES Super Nintendo Newman/Haas Indy Car Featuring Nigel Mansell (USA) Sealed Video Game",
            "Ayrton Senna Signed OMP Replica Racing Suit - JSA LOA",
            "Oct. 10, 2004 - Japanese Grand Prix - Michael Schumacher Race-Worn, Photo-Matched Scuderia Ferrari Suit",
            "Mika Hakkinen Signed Sparco Racing Glove - Beckett",
            "Nigel Mansell/Randy Owens Signed Serigraph (#59/130) - 13 x 20 - Beckett",
            "1992 Juan Manuel Fangio Signed, Framed Pirelli Print LE (#489/500)",
            "Aug. 27, 1978 - Mario Andretti Signed, Inscribed Final F1 Win Pass - Dutch Grand Prix - PSA Authentic",
            "Pierre Gasly Signed Alpine F1 Team Mini Helmet - Includes Signed Driver Card - Beckett"]
    keep = ["2025 Topps Chrome F1 Helmet Collection SuperFractor #HC-1 Kimi Antonelli Rookie Card (#1/1)",
            "2025 Topps Dynasty F1 Racing Glove Jumbo Patch Autograph #AFJPV-AAN Kimi Antonelli",
            "2005 Futera Grand Prix Memorabilia #DM11 Damon Hill Relic Card - PSA MINT 9",
            "1959 Top Flight Stars #21 Juan Manuel Fangio - PSA GEM MT 10",
            "1992 Grid Formula One #188 Ayrton Senna - PSA GEM MT 10",
            "2024 Topps Chrome F1 Box Topper Autograph Lewis Hamilton",
            "2025 Topps Chrome LogoFractor F1 Mega Box Exclusive Red #16 Pierre Gasly",
            "2024 Topps Now F1 #12 Max Verstappen Monaco - Sealed",
            "2025 Topps Lights Out F1 Autographs Bright Future Gold Framed Kimi Antonelli Signed Rookie Card (#1/1)",
            "2024 Topps Eccellenza F1 Reliquia Orange Lando Norris Race-Worn Patch Card (#4/5)",
            "2020 Topps Chrome F1 Sapphire Edition Short Print Variation #1 Lewis Hamilton - PSA MINT 9"]
    for label, cond in [("sealed product / memorabilia excluded (%d)" % len(junk), all(is_excluded(t) for t in junk)),
                        ("real cards kept (%d)" % len(keep), not any(is_excluded(t) for t in keep))]:
        ok &= cond
        print(f"{'PASS' if cond else 'FAIL'}  [filter] {label}")
    if not all(is_excluded(t) for t in junk): print("      missed:", [t[:60] for t in junk if not is_excluded(t)])
    if any(is_excluded(t) for t in keep): print("      wrongly dropped:", [(t[:60], is_excluded(t)) for t in keep if is_excluded(t)])
    # driver matching: whole words, and the people who share a surname
    who = lambda t: parse_title(t).get("driver_id")
    for label, cond in [
        ("Christian Horner is not Christian Ho", who("2024 Topps Chrome F1 Christian Horner Team Principal") != "ho"),
        ("Christian Ho still matches", who("2026 Topps Chrome F1 Christian Ho #60 1st") == "ho"),
        ("Mick Schumacher is not Michael", who("2021 Topps Chrome F1 Mick Schumacher Rookie") != "schumacher"),
        ("Michael Schumacher matches", who("2020 Topps Chrome F1 Michael Schumacher Legend") == "schumacher"),
        ("Luca Badoer is not Brando", who("1999 Formula 1 Luca Badoer Minardi card") != "badoer"),
        ("Rubens Barrichello is not Fernando", who("2026 Topps Chrome F1 Rubens Barrichello Autograph") != "fbarrichello"),
        ("Fernando Barrichello matches", who("2026 Topps Chrome F1 Fernando Barrichello 1st") == "fbarrichello"),
        ("Fittipaldi Jr goes to the grandson", who("2026 Topps Chrome F1 Emerson Fittipaldi Jr 1st F2") == "fittipaldijr"),
        ("plain Emerson Fittipaldi goes to the champion", who("2026 Topps Chrome F1 Legends Emerson Fittipaldi #160") == "fittipaldi"),
        ("Damon and Graham Hill stay apart", who("2026 Topps Chrome F1 Damon Hill") == "damonhill" and who("2026 Topps Chrome F1 Graham Hill") == "grahamhill"),
        ("Leclerc still matches (word boundaries)", who("2023 Topps Chrome F1 Charles Leclerc Red Refractor") == "leclerc"),
        ("Häkkinen with the accent", who("2026 Topps Chrome F1 Mika Häkkinen Legends") == "hakkinen"),
    ]:
        ok &= bool(cond)
        print(f"{'PASS' if cond else 'FAIL'}  [drivers] {label}")
    # Goldin's price paid = winning bid + buyer's premium (live lots keep the bid)
    sold = build_sale("goldin", "x-sold", "https://goldin.co/item/x-sold",
                      "2026 Topps Chrome Disney Cars Authentic Autographs X-Fractor #AA-LH Lewis Hamilton Signed Card (#04/10) - PSA GEM MT 10",
                      price=26000.0, sale_date="2026-12-17", sale_type="auction")
    with_premium(sold, 22.0); with_premium(sold, 22.0)
    for label, cond in [
        ("$26,000 bid + 22% = $31,720 paid, bid kept", sold.price_usd == 31720 and sold.price_original == 26000.0),
        ("applied once (flag)", sold.flags.count("price:with_premium") == 1),
        ("half-up rounding like SQL ($1,125 + 22% = $1,373)", paid_price(1125, 22) == 1373),
        ("no premium -> no change", paid_price(500, None) is None and paid_price(500, 0) is None),
        # Goldin's $19 minimum (goldin.co calculateBuyersPremium): checked on goldin.co Dec 20 2026 --
        # 2023 NSCC Gold Sainz /50, $43 winning bid, ended 2026-12-18T04:55:23Z -> lot page shows $62
        ("$43 bid after 2024-06-22 pays the $19 minimum = $62", paid_price(43, 22, "2026-12-18T04:55:23Z") == 62),
        ("bare sale date counts from 2024-06-22 on", paid_price(43, 22, "2024-06-22") == 62 and paid_price(43, 22, "2024-06-21") == 52),
        ("$86.36 is Goldin's cut-off ($86 -> $105, $87 -> $106)", paid_price(86, 22, "2026-01-01") == 105 and paid_price(87, 22, "2026-01-01") == 106),
        ("cut-off ignores the lot's rate (20% lot: $90 -> $108)", paid_price(80, 20, "2026-01-01") == 99 and paid_price(90, 20, "2026-01-01") == 108),
        ("before 2024-06-22: percentage only ($43 -> $52)", paid_price(43, 22, "2024-06-21T03:00:00Z") == 52),
        ("Fixed Price lots: no minimum ($43 -> $52)", paid_price(43, 22, "2026-12-18", fixed=True) == 52),
    ]:
        ok &= bool(cond)
        print(f"{'PASS' if cond else 'FAIL'}  [goldin premium] {label}")
    cheap = build_sale("goldin", "x-cheap", "https://goldin.co/item/x-cheap", "2026 Topps Now F1 #38 Lewis Hamilton - PSA GEM MT 10",
                       price=51.0, sale_date="2026-12-18", sale_type="auction", ends_at="2026-12-18T03:34:47Z")
    with_premium(cheap, 22.0)
    ok &= cheap.price_usd == 70 and cheap.price_original == 51.0
    print(f"{'PASS' if cheap.price_usd == 70 else 'FAIL'}  [goldin premium] with_premium applies the minimum ($51 bid -> $70)")
    # Fanatics sale pages: linked the way Fanatics' own sales-history site links them (old /item/ links 404)
    u = "fef014e6-b931-11f1-a7e3-02ffe0c2e509"
    for label, cond in [
        ("weekly auction -> /weekly/<listingUuid>", fanatics_url({"listingUuid": u, "auctionType": "WEEKLY", "marketplaceSource": "auction"}) == f"https://www.fanaticscollect.com/weekly/{u}"),
        ("premier auction -> /premier/<listingUuid>", fanatics_url({"listingUuid": u, "auctionType": "PREMIER"}) == f"https://www.fanaticscollect.com/premier/{u}"),
        ("marketplace sale (bo) -> /buy-now/<listingUuid>", fanatics_url({"listingUuid": u, "auctionType": "FIXED", "marketplaceSource": "bo"}) == f"https://www.fanaticscollect.com/buy-now/{u}"),
        ("legacy FIXED / MONTHLY: no page", fanatics_url({"listingUuid": u, "auctionType": "FIXED"}) is None and fanatics_url({"listingUuid": u, "auctionType": "MONTHLY"}) is None),
        ("no listing id: no link", fanatics_url({"auctionType": "WEEKLY"}) is None),
    ]:
        ok &= bool(cond)
        print(f"{'PASS' if cond else 'FAIL'}  [fanatics link] {label}")
    print("-"*60)
    print("ALL PASS" if ok else "FAILURES ABOVE")
    return 0 if ok else 1


def diagnose():
    """v3: capture the /api/lots REQUEST (method/url/body/headers) and a FULL lot
    object, so we can call Goldin's search API directly. Also drives the on-page
    search box to trigger a real filtered query."""
    ad = GoldinAdapter(); q = "antonelli"
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("Playwright not installed"); return 1
    reqs, lot_samples = [], []
    def on_request(req):
        if "/api/lots" in req.url:
            hk = {k: v[:60] for k, v in (req.headers or {}).items()
                  if k.lower() in ("authorization", "x-api-key", "apikey", "content-type",
                                   "x-algolia-api-key", "x-algolia-application-id")}
            reqs.append((req.method, req.url, (req.post_data or "")[:700], hk))
    def on_response(resp):
        if "/api/lots" in resp.url:
            try:
                blob = resp.json()
                sa = blob.get("searchalgolia") if isinstance(blob, dict) else None
                lots = (sa.get("lots") if isinstance(sa, dict) else None) or find_lot_array(blob)
                if lots: lot_samples.append(lots[0])
            except Exception: pass
    print("DIAGNOSE v3 — /api/lots request + full lot object\n" + "="*70)
    with sync_playwright() as p:
        br = p.chromium.launch()
        pg = br.new_page(user_agent=UA)
        pg.on("request", on_request); pg.on("response", on_response)
        try:
            pg.goto(f"{ad.base}/buy", wait_until="domcontentloaded", timeout=40000)
            pg.wait_for_timeout(6000)
        except Exception as e:
            print("  goto error:", str(e)[:100])
        print("\n-- attempting on-page search for 'antonelli' --")
        typed = False
        for sel in ["input[type='search']", "input[placeholder*='Search' i]",
                    "input[name*='search' i]", "[role='searchbox']", "input[type='text']"]:
            try:
                el = pg.query_selector(sel)
                if el:
                    el.click(); el.fill(q); pg.keyboard.press("Enter")
                    pg.wait_for_timeout(6000); typed = True
                    print(f"   typed into: {sel}"); break
            except Exception:
                continue
        if not typed:
            print("   no search box matched — showing the default request format instead")
        br.close()
    print(f"\n=== /api/lots REQUESTS ({len(reqs)}) ===")
    for m, u, body, hk in reqs[:8]:
        print(f"  {m} {u[:170]}")
        if body: print(f"      body: {body}")
        if hk:   print(f"      headers: {hk}")
    print(f"\n=== FULL sample lot ({len(lot_samples)} seen) ===")
    if lot_samples:
        for k, v in lot_samples[-1].items():
            print(f"  {k}: {str(v)[:90]}")
    print("\n" + "="*70 + "\nPaste this back — I'll wire a direct requests call to the search API.")
    return 0




def probe_sold():
    """POST several queryType/filter variants to lots_v2 to find one that returns
    ENDED/SOLD lots (past end_timestamp). Direct API — no browser."""
    from collections import Counter
    import datetime as _dt
    api = GoldinAdapter.LOTS_API; kw = "antonelli"
    variants = [
        {"queryType": "Featured"},
        {"queryType": "Ended"}, {"queryType": "Sold"}, {"queryType": "Closed"},
        {"queryType": "Past"}, {"queryType": "PastAuctions"}, {"queryType": "Archive"},
        {"queryType": "Prices"}, {"queryType": "PricesRealized"}, {"queryType": "All"},
        {"queryType": "Featured", "status": "Sold"},
        {"queryType": "Featured", "sortBy": "end_timestamp", "sortOrder": "desc"},
    ]
    now = _dt.datetime.now(_dt.timezone.utc)
    print("PROBE — looking for a queryType that returns ended/sold lots\n" + "="*72)
    for v in variants:
        body = {"search": {**v, "keyword": kw, "size": 12, "from": 0, "hasAnalyticsConsent": False}}
        try:
            r = requests.post(api, json=body, timeout=20,
                              headers={"User-Agent": UA, "Content-Type": "application/json",
                                       "Origin": "https://goldin.co", "Referer": "https://goldin.co/"})
            code, data = r.status_code, r.json()
        except Exception as e:
            print(f"  {str(v):54} -> ERROR {str(e)[:40]}"); continue
        lots = ((data or {}).get("searchalgolia") or {}).get("lots") or []
        st = Counter((l.get("status") or "?") for l in lots)
        past = 0
        for l in lots:
            e = (l.get("end_timestamp") or "")
            try:
                if e and _dt.datetime.fromisoformat(e.replace("Z", "+00:00")) < now: past += 1
            except Exception: pass
        print(f"  HTTP{code} {str(v):50} -> {len(lots):2} lots | status={dict(st)} | past_end={past}")
        if lots:
            s = lots[0]
            print(f"          e.g. end={s.get('end_timestamp')} price={s.get('current_price')} '{(s.get('title') or '')[:42]}'")
    print("\n" + "="*72 + "\nWinner = the variant with status like Sold/Closed or past_end>0.")
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="fetch + print, no DB write")
    ap.add_argument("--ignore-robots", action="store_true", help="only if you have permission")
    ap.add_argument("--selftest", action="store_true", help="validate parser/cleaning/dedup offline")
    ap.add_argument("--diagnose", action="store_true", help="render Goldin once and report what it returns")
    ap.add_argument("--probe", action="store_true", help="try queryType variants to find sold/ended lots")
    ap.add_argument("--only", default="", help="comma-separated sources to run, e.g. fanatics (default: all)")
    ap.add_argument("--ebay-census", action="store_true", help="count eBay's F1 listings by buying option; saves nothing")
    ap.add_argument("--closing", action="store_true", help="refresh only Goldin lots closing soon (run every ~10 min near the close)")
    a = ap.parse_args()
    if a.closing: sys.exit(closing_run(dry=a.dry_run))
    if a.selftest: sys.exit(selftest())
    if a.diagnose: sys.exit(diagnose())
    if a.probe: sys.exit(probe_sold())
    if a.ebay_census: sys.exit(ebay_census())
    run(dry=a.dry_run, ignore_robots=a.ignore_robots,
        only={x.strip() for x in a.only.split(",") if x.strip()} or None)
