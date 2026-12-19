#!/usr/bin/env python3
"""
f2f3_results.py: F2 and F3 feature-race results -> Supabase public.race_results.

One row per round: race_id f2-<race> / f3-<race> (<race> = the hub's race id, so the
row gets the right flag), race_date = the day of the feature race, results =
{series, raceLabel, gp, winner, top (first six), prospect, source}. /hub shows the
newest row of each series above the prospects cards (feederResultsHTML in hub.html).

SOURCE: the official sites, www.fiaformula2.com and www.fiaformula3.com.
  /en/racing/<season>          links every round of the season
  /en/racing/<season>/<round>  server-renders the round into the page: every session
                               with its local start/end time and state, and the
                               classification of the round's last race, which is its
                               (last) feature race
Plain GETs, no key. Until Dec 2026 this read Motorsport Week's category feed, which
stopped carrying a findable "Feature Race Results" article in September; the job still
exited 0, so Baku, Lusail and Yas Marina went missing for three months.

EACH RUN, per series: every round of the season whose feature race is over, from the
series' first stored row of the season on, that has no row yet, is read and stored. A
weekend with two feature races (Baku 2026) stores the second. The run exits 1, a
failed run in GitHub, when
  - a feature race ended more than GRACE ago and its page has no classification,
  - a page can't be fetched or no longer carries the data read here,
  - Supabase can't be read or written.
Before March a season page that isn't up yet is the off-season, not a failure.

  python f2f3_results.py                    catch up and write
  python f2f3_results.py --dry-run          print the rows, write nothing
  python f2f3_results.py --round baku       re-read one round (site slug), overwrite its row
  python f2f3_results.py --round madrid --season 2026 --series f3

ENV: SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SERVICE_KEY); a dry run can
read with SUPABASE_ANON_KEY instead. Prospects (the "id" of a top-six entry, and
"prospect") are the hub's tier:'prospect' drivers, read from hub.html beside this file.
Requires: requests.
"""
import argparse
import datetime as dt
import json
import os
import re
import sys
import time
import unicodedata

import requests

UA = "f1cardindex-results/2.0 (+https://www.f1cardindex.com)"
SITES = {"f2": "https://www.fiaformula2.com", "f3": "https://www.fiaformula3.com"}
GRACE = dt.timedelta(hours=12)   # after a feature race's scheduled end, its result must be up
PAUSE = 1.0                      # seconds between page fetches
HUB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "hub.html")

# Official round slug -> the hub's race id (RACES in hub.html). A round missing here is
# stored as <series>-<slug> with a warning on the run, and the hub shows it without a flag.
ROUND_TO_RACE = {
    "melbourne": "aus", "miami-gardens": "mia", "montreal": "can", "monte-carlo": "mon",
    "barcelona": "esp", "spielberg": "aut", "silverstone": "gbr", "spa-francorchamps": "bel",
    "budapest": "hun", "monza": "ita", "madrid": "mad", "baku": "aze", "lusail": "qat",
    "yas-marina": "abu",
}

ERRORS, WARNINGS = [], []


def say(msg=""):
    print(msg, flush=True)


def error(msg):
    ERRORS.append(msg)
    say("  ERROR " + msg)


def warn(msg):
    WARNINGS.append(msg)
    say("  WARNING " + msg)


def fetch(url):
    """GET, retried once on a network error or a 5xx. Returns the response."""
    why = ""
    for attempt in range(2):
        if attempt:
            time.sleep(5)
        try:
            r = requests.get(url, headers={"User-Agent": UA}, timeout=30)
        except requests.RequestException as e:
            why = str(e)
            continue
        if r.status_code < 500:
            return r
        why = "HTTP %s" % r.status_code
    raise RuntimeError("%s: %s" % (url, why))


# ---- the site's page data --------------------------------------------------------------

PUSH = re.compile(r'self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)')


def page_data(html):
    """The server-rendered data of a Next.js page: its flight chunks, joined."""
    return "".join(json.loads('"' + m.group(1) + '"') for m in PUSH.finditer(html))


def sessions_of(data):
    """The round's session list ("meetingSessions"), or None when the page has none or
    more than one different list."""
    found, dec = [], json.JSONDecoder()
    for m in re.finditer(r'"meetingSessions":(?=\[)', data):
        try:
            val = dec.raw_decode(data, m.end())[0]
        except ValueError:
            continue
        if isinstance(val, list) and val not in found:
            found.append(val)
    return found[0] if len(found) == 1 else None


def meeting_end(data):
    """The round's last day ("meetingEndDate", local), or None."""
    days = set(re.findall(r'"meetingEndDate":"(\d{4}-\d{2}-\d{2})', data))
    return days.pop() if len(days) == 1 else None


def feature_race(sessions):
    """The round's last feature race session, or None."""
    races = [s for s in sessions if str(s.get("sessionType") or "").lower() == "race"
             and "feature" in str(s.get("shortName") or s.get("text") or "").lower()]
    return max(races, key=lambda s: str(s.get("startTime") or "")) if races else None


def utc(local, offset):
    """Session times are local ('2026-09-26T11:00:00') with a gmtOffset ('+04:00')."""
    t = dt.datetime.fromisoformat(str(local))
    if t.tzinfo is None:
        t = dt.datetime.fromisoformat(str(local) + (offset or "+00:00"))
    return t.astimezone(dt.timezone.utc)


def classification(session):
    """Classified finishers in order, [{'pos': 1, 'name': 'Alexander Dunne'}, ...], or []
    when the session has none that starts at P1."""
    out = []
    for x in session.get("results") or []:
        if str(x.get("completionStatusCode") or "").upper() != "OK":
            continue                                   # DNF / DNS / DSQ
        try:
            pos = int(x.get("positionNumber"))
        except (TypeError, ValueError):
            continue
        name = " ".join(str(x.get(k) or "").strip() for k in ("driverFirstName", "driverLastName"))
        out.append({"pos": pos, "name": name.strip() or str(x.get("driverShortName") or "").strip()})
    out.sort(key=lambda r: r["pos"])
    return out if out and out[0]["pos"] == 1 and all(r["name"] for r in out[:6]) else []


# ---- prospects -------------------------------------------------------------------------

FOLD = str.maketrans({"ł": "l", "Ł": "L", "ø": "o", "Ø": "O", "đ": "d", "Đ": "D",
                      "ß": "ss", "æ": "ae", "Æ": "Ae"})


def name_key(name):
    """'Maciej Gładysz' -> 'maciej gladysz', 'Emerson Fittipaldi Jr.' -> 'emerson fittipaldi'."""
    s = unicodedata.normalize("NFKD", str(name or "").translate(FOLD))
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    return " ".join(w for w in re.sub(r"[^a-z]+", " ", s).split() if w not in ("jr", "sr"))


class Prospects:
    """The hub's prospects (hub.html seed entries with tier:'prospect'), matched on the
    full name, else on a surname only one prospect has plus the same first initial."""

    def __init__(self, path):
        try:
            with open(path, encoding="utf-8") as f:
                text = f.read()
        except OSError:
            text = ""
        self.full, by_last = {}, {}
        for m in re.finditer(r"\{id:'([a-z0-9-]+)',name:'((?:[^'\\\n]|\\.)*)'[^\n]*?tier:'prospect'", text):
            key = name_key(m.group(2).replace("\\'", "'"))
            if key:
                self.full[key] = m.group(1)
                by_last.setdefault(key.split()[-1], []).append((m.group(1), key.split()[0]))
        self.last = {k: v[0] for k, v in by_last.items() if len(v) == 1}

    def __len__(self):
        return len(self.full)

    def match(self, name):
        key = name_key(name)
        if key in self.full:
            return self.full[key]
        parts = key.split()
        if len(parts) > 1 and parts[-1] in self.last:
            pid, first = self.last[parts[-1]]
            if first[:1] == parts[0][:1]:
                return pid
        return None


# ---- Supabase --------------------------------------------------------------------------

class Supabase:
    def __init__(self, dry_run):
        self.url = (os.environ.get("SUPABASE_URL") or "").rstrip("/")
        self.key = (os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or os.environ.get("SUPABASE_SERVICE_KEY")
                    or (os.environ.get("SUPABASE_ANON_KEY") if dry_run else None))
        if not (self.url and self.key):
            raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are not set")

    def headers(self, **extra):
        return dict({"apikey": self.key, "Authorization": "Bearer " + self.key}, **extra)

    def rows(self, series):
        r = requests.get(self.url + "/rest/v1/race_results", timeout=30, headers=self.headers(),
                         params={"select": "race_id,race_date", "race_id": "like.%s-*" % series})
        if r.status_code != 200:
            raise RuntimeError("reading race_results: HTTP %s %s" % (r.status_code, r.text[:200]))
        return r.json()

    def upsert(self, row):
        # one write on the unique race_id: an existing row keeps its id and created_at
        r = requests.post(self.url + "/rest/v1/race_results", params={"on_conflict": "race_id"},
                          headers=self.headers(**{"Content-Type": "application/json",
                                                  "Prefer": "resolution=merge-duplicates,return=minimal"}),
                          data=json.dumps(row), timeout=30)
        if r.status_code >= 300:
            raise RuntimeError("writing %s: HTTP %s %s" % (row["race_id"], r.status_code, r.text[:200]))


# ---- a series --------------------------------------------------------------------------

def run_series(series, season, now, args, db, prospects):
    site, label = SITES[series], series.upper()
    season_url = "%s/en/racing/%s" % (site, season)
    try:
        r = fetch(season_url)
        why = "" if r.status_code == 200 else "HTTP %s" % r.status_code
    except RuntimeError as e:
        r, why = None, str(e)
    if why:
        if now.month < 3 and not args.season:
            say("%s %s: no season page yet (%s): off-season, nothing to read" % (label, season, why))
            return
        raise RuntimeError("%s: %s" % (season_url, why))
    slugs = []
    for slug in re.findall(r"/en/racing/%s/([a-z0-9-]+)" % season, r.text):
        if slug not in slugs:
            slugs.append(slug)
    if not slugs:
        raise RuntimeError("%s links no rounds" % season_url)

    mine = [x for x in db.rows(series) if str(x.get("race_date") or "").startswith("%s-" % season)]
    ids = {x["race_id"] for x in mine}
    by_date = {x["race_date"]: x["race_id"] for x in mine}
    since = min(by_date) if by_date else None
    say("%s %s: %d rounds; %d rows stored this season%s" % (
        label, season, len(slugs), len(mine), " (from %s)" % since if since else ""))

    if args.round:
        if args.round not in slugs:
            say("  no round '%s' in %s %s" % (args.round, label, season))
            return
        slugs = [args.round]

    found = 0
    for slug in slugs:
        rid = "%s-%s" % (series, ROUND_TO_RACE.get(slug, slug))
        if rid in ids and not args.round:
            continue                                   # stored
        url = "%s/%s" % (season_url, slug)
        time.sleep(PAUSE)
        try:
            page = fetch(url)
        except RuntimeError as e:
            error(str(e))
            continue
        if page.status_code != 200:
            error("%s: HTTP %s" % (url, page.status_code))
            continue
        data = page_data(page.text)
        last_day = meeting_end(data)
        if last_day and last_day > now.date().isoformat():
            continue                                   # round still to come (its sessions may not be up)
        sessions = sessions_of(data)
        fr = feature_race(sessions) if sessions else None
        if not fr:
            error("%s: no %s found on the page (site changed?)" % (url, "feature race" if sessions else "session list"))
            continue
        try:
            end = utc(fr.get("endTime") or fr["startTime"], fr.get("gmtOffset"))
        except (KeyError, ValueError) as e:
            error("%s: unreadable feature race time (%s)" % (url, e))
            continue
        day, name = str(fr["startTime"])[:10], str(fr.get("shortName") or "Feature Race")
        if now < end:
            continue                                   # not run yet
        if not args.round and ((since and day < since) or day in by_date):
            continue                                   # before this season's first row, or stored under another id

        rows = classification(fr)
        res = fr.get("results") or [{}]
        final = str(res[0].get("version") or "").lower() == "final" or str(fr.get("state") or "").lower() == "completed"
        if not rows or (not final and now < end + GRACE):
            if now < end + GRACE:
                say("  %-17s %s %s ended %s UTC: no final classification yet" % (slug, name, day, end.strftime("%H:%M")))
            elif re.search(r"cancel|abandon", str(fr.get("state") or ""), re.I):
                warn("%s %s %s %s: %s, nothing to store" % (label, slug, name, day, fr.get("state")))
            else:
                error("%s %s %s ran %s but %s has no classification for it" % (label, slug, name, day, url))
            continue

        if slug not in ROUND_TO_RACE:
            warn("%s round '%s' has no hub race id in ROUND_TO_RACE: stored as %s, no flag on /hub" % (label, slug, rid))
        if args.round and day in by_date:
            rid = by_date[day]                         # overwrite the row that holds this race
        top = [{"pos": x["pos"], "name": x["name"], "id": prospects.match(x["name"])} for x in rows[:6]]
        prospect = next((dict(t) for t in top if t["id"]), None)
        results = {"series": series, "raceLabel": "%s %s" % (label, "Feature" if name == "Feature Race" else name),
                   "gp": slug, "winner": dict(top[0]), "top": top, "prospect": prospect, "source": url}
        found += 1
        say("  %-17s %-7s %s %s: %s (%d classified)%s" % (
            slug, rid, day, results["raceLabel"],
            ", ".join("%d %s" % (t["pos"], t["name"]) for t in top[:3]), len(rows),
            " · prospect %s P%d" % (prospect["id"], prospect["pos"]) if prospect else ""))
        if args.dry_run:
            continue
        try:
            db.upsert({"race_id": rid, "race_date": day, "results": results,
                       "updated_at": now.isoformat()})
            say("    written")
        except RuntimeError as e:
            error(str(e))
    if not found:
        say("  nothing new")


def main():
    ap = argparse.ArgumentParser(description="F2/F3 feature-race results -> Supabase race_results")
    ap.add_argument("--dry-run", action="store_true", help="print the rows, write nothing")
    ap.add_argument("--round", help="re-read this round (site slug, e.g. yas-marina) and overwrite its row")
    ap.add_argument("--season", type=int, metavar="YEAR", help="default: this year")
    ap.add_argument("--series", choices=("f2", "f3"), action="append", help="default: both")
    args = ap.parse_args()
    if args.round and not re.fullmatch(r"[a-z0-9-]{2,40}", args.round):
        ap.error("--round takes a site slug, like baku or yas-marina")
    if args.season and not 2020 <= args.season <= 2100:
        ap.error("--season takes a year")

    now = dt.datetime.now(dt.timezone.utc)
    season = args.season or now.year
    prospects = Prospects(HUB)
    if not len(prospects):
        warn("no tier:'prospect' drivers read from %s: rows get no prospect ids" % HUB)
    try:
        db = Supabase(args.dry_run)
    except RuntimeError as e:
        db = None
        error(str(e))
    if db:
        for series in args.series or ("f2", "f3"):
            try:
                run_series(series, season, now, args, db, prospects)
            except (RuntimeError, requests.RequestException, ValueError) as e:
                error("%s: %s" % (series.upper(), e))

    for w in WARNINGS:
        say("::warning::" + w)
    if ERRORS:
        for e in ERRORS:
            say("::error::" + e)
        sys.exit(1)


if __name__ == "__main__":
    main()
