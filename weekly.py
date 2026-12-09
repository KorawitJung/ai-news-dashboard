"""Weekly trends: the input the Sunday routine reads, and the checked article the site shows.

Run `python weekly.py export` after the routine pushes brief/weekly-request.json. It reads the requested
week (Sunday to Saturday) and the week before it from the public AI news archive, then writes
brief/weekly/<week_start>.input.json. The routine writes brief/weekly/<week_start>.json next to it.

The article is written by a routine that reads untrusted news text, so load_weekly() keeps only
well-formed fields and links found in that week's input, and counts the theme numbers itself.
"""

from __future__ import annotations

import json
import re
import sys
import urllib.request
from datetime import date, datetime, timedelta
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
WEEKLY_DIR = BASE_DIR / "brief" / "weekly"
REQUEST_PATH = BASE_DIR / "brief" / "weekly-request.json"
ARCHIVE_API = "https://korawitjung.github.io/ai-news-archive-site/api"

# Stacking order of the topics-by-day chart, checked for colour-blind separation of neighbours.
# General goes last, as the grey "other" band.
CATEGORIES = ("Business", "Models & Research", "Policy & Society", "Products", "Health & Science",
              "Chips & Hardware", "Thailand", "General")
SECTIONS = ("interesting", "concerning", "watch")
MAX_TITLE = 300
MAX_WEEKS = 52
MAX_THEMES = 8
MAX_KEYWORDS = 12
MAX_ITEMS_PER_SECTION = 4
MAX_LINKS_PER_ITEM = 3
ARTICLE_LIMITS = {"title_th": 200, "title_en": 200, "intro_th": 4000, "intro_en": 4000}
ITEM_LIMITS = {"title_th": 200, "body_th": 3000, "title_en": 200, "body_en": 3000}
MAX_ARTICLE_BYTES = 65536  # the size limit the workflow's guard puts on a pushed article
THEME_ID_RE = re.compile(r"[a-z0-9-]{1,30}")
WEEK_FILE_RE = re.compile(r"\d{4}-\d{2}-\d{2}")


# --------------------------------------------------------------------------- export (workflow)

def week_dates(start: date) -> list[str]:
    return [(start + timedelta(days=i)).isoformat() for i in range(7)]


def fetch_json(path: str) -> dict:
    req = urllib.request.Request(f"{ARCHIVE_API}/{path}", headers={"User-Agent": "ai-daily-weekly"})
    with urllib.request.urlopen(req, timeout=30) as res:
        return json.load(res)


def read_request(today: date) -> tuple[str, date]:
    raw = json.loads(REQUEST_PATH.read_text(encoding="utf-8"))
    requested, week_start = raw["requested"], date.fromisoformat(raw["week_start"])
    if week_start.weekday() != 6:
        raise SystemExit(f"week_start {week_start} is not a Sunday.")
    if week_start + timedelta(days=6) >= today:
        raise SystemExit(f"The week of {week_start} hasn't ended yet; it ends on Saturday.")
    return str(requested), week_start


def collect_week(dates: list[str], saved: set[str]) -> tuple[list[str], list[dict], list[dict]]:
    """Headlines of the saved days, each link counted once on the first day it appeared."""
    saved_days, headlines, briefs, seen = [], [], [], set()
    for day in dates:
        if day not in saved:
            continue
        snap = fetch_json(f"days/{day}.json")
        saved_days.append(day)
        for link in snap.get("links", []):
            url = link.get("original_url") or link.get("url")
            if not isinstance(url, str) or not url.startswith(("https://", "http://")) or url in seen:
                continue
            seen.add(url)
            headlines.append({"date": day, "title": str(link.get("title", ""))[:MAX_TITLE],
                              "source": str(link.get("source", "")), "category": str(link.get("category", "General")),
                              "url": url, "coverage": link.get("coverage", 1)})
        items = [{k: it.get(k) for k in ("title_th", "title_en", "summary_en", "url", "source")}
                 for it in snap.get("brief") or [] if isinstance(it, dict)]
        if items:
            briefs.append({"date": day, "items": items})
    return saved_days, headlines, briefs


def export() -> Path:
    today = datetime.now().astimezone().date()
    requested, start = read_request(today)
    saved = {d["date"] for d in fetch_json("days.json")["days"]}
    this_days, headlines, briefs = collect_week(week_dates(start), saved)
    prev_days, prev_headlines, _ = collect_week(week_dates(start - timedelta(days=7)), saved)
    if not headlines:
        raise SystemExit(f"The archive has no saved days for the week of {start}.")
    data = {
        "requested": requested,
        "generated": datetime.now().astimezone().isoformat(timespec="seconds"),
        "week_start": start.isoformat(),
        "days": week_dates(start),
        "saved_days": this_days,
        "headlines": headlines,
        "briefs": briefs,
        "previous": {"week_start": (start - timedelta(days=7)).isoformat(), "saved_days": prev_days,
                     "headlines": [{k: h[k] for k in ("date", "title", "category")} for h in prev_headlines]},
    }
    WEEKLY_DIR.mkdir(parents=True, exist_ok=True)
    path = WEEKLY_DIR / f"{start.isoformat()}.input.json"
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {len(headlines)} headlines from {len(this_days)} days to {path}")
    return path


# --------------------------------------------------------------------------- load (site build)

def _text(raw: dict, limits: dict[str, int]) -> dict | None:
    if not all(isinstance(raw.get(k), str) and raw[k].strip() for k in limits):
        return None
    return {k: raw[k].strip()[:n] for k, n in limits.items()}


def clean_themes(raw: object) -> list[dict]:
    themes, ids = [], set()
    for t in raw if isinstance(raw, list) else []:
        if not isinstance(t, dict) or not isinstance(t.get("id"), str) or not THEME_ID_RE.fullmatch(t["id"]):
            continue
        names = _text(t, {"name_th": 60, "name_en": 60})
        words = [w.strip().lower() for w in t.get("keywords", []) if isinstance(w, str) and 2 <= len(w.strip()) <= 40]
        if not names or not words or t["id"] in ids:
            continue
        ids.add(t["id"])
        themes.append({"id": t["id"], **names, "keywords": list(dict.fromkeys(words))[:MAX_KEYWORDS]})
        if len(themes) == MAX_THEMES:
            break
    return themes


def clean_sections(raw: object, headlines: list[dict], theme_ids: set[str]) -> dict[str, list[dict]]:
    """Items cite headlines by their number in the digest (#1 is headlines[0])."""
    sections = {}
    for key in SECTIONS:
        items = []
        for it in (raw.get(key) if isinstance(raw, dict) and isinstance(raw.get(key), list) else []):
            text = _text(it, ITEM_LIMITS) if isinstance(it, dict) else None
            refs = it.get("refs") if text else None
            nums = [n for n in dict.fromkeys(refs) if type(n) is int and 1 <= n <= len(headlines)] if isinstance(refs, list) else []
            if not nums:
                continue
            links = [{k: headlines[n - 1][k] for k in ("url", "title", "source")} for n in nums[:MAX_LINKS_PER_ITEM]]
            items.append({**text, "theme": it.get("theme") if it.get("theme") in theme_ids else None, "links": links})
            if len(items) == MAX_ITEMS_PER_SECTION:
                break
        sections[key] = items
    return sections


def count_by_day(headlines: list[dict], days: list[str], saved: list[str], match) -> list[int | None]:
    counts = {d: 0 for d in saved}
    for h in headlines:
        if h["date"] in counts and match(h):
            counts[h["date"]] += 1
    return [counts.get(d) for d in days]


def average(daily: list[int | None]) -> float | None:
    known = [n for n in daily if n is not None]
    return round(sum(known) / len(known), 1) if known else None


def build_week(article: dict, data: dict) -> dict | None:
    head = _text(article, ARTICLE_LIMITS)
    themes = clean_themes(article.get("themes"))
    if not head or not themes or not isinstance(article.get("generated"), str):
        return None
    sections = clean_sections(article.get("sections"), data["headlines"], {t["id"] for t in themes})
    if not any(sections.values()):
        return None

    days, saved, prev = data["days"], data["saved_days"], data["previous"]
    prev_days = week_dates(date.fromisoformat(prev["week_start"]))
    out_themes = []
    for t in themes:
        hit = lambda h, words=t["keywords"]: any(w in h["title"].lower() for w in words)
        daily = count_by_day(data["headlines"], days, saved, hit)
        prev_daily = count_by_day(prev["headlines"], prev_days, prev["saved_days"], hit)
        out_themes.append({k: t[k] for k in ("id", "name_th", "name_en", "keywords")}
                          | {"daily": daily, "total": sum(n or 0 for n in daily),
                             "avg": average(daily), "prev_avg": average(prev_daily)})
    topics = {c: count_by_day(data["headlines"], days, saved, lambda h, c=c: h["category"] == c) for c in CATEGORIES}
    return {
        **head,
        "week_start": data["week_start"], "week_end": days[-1], "days": days,
        "saved_days": saved, "prev_saved_days": len(prev["saved_days"]),
        "generated": article["generated"][:40], "model": str(article.get("model", ""))[:60],
        "headline_count": len(data["headlines"]),
        "themes": out_themes,
        "topics": [{"category": c, "daily": d} for c, d in topics.items() if any(d)],
        "sections": sections,
    }


def load_weekly() -> list[dict]:
    """Every published week, newest first."""
    weeks = []
    for path in sorted(WEEKLY_DIR.glob("*.json"), reverse=True):
        if not WEEK_FILE_RE.fullmatch(path.stem):
            continue
        try:
            article = json.loads(path.read_text(encoding="utf-8"))
            data = json.loads((WEEKLY_DIR / f"{path.stem}.input.json").read_text(encoding="utf-8"))
            week = build_week(article, data) if isinstance(article, dict) else None
        except (OSError, ValueError, KeyError, TypeError):
            week = None
        if week:
            weeks.append(week)
        if len(weeks) == MAX_WEEKS:
            break
    return weeks


# --------------------------------------------------------------------------- routine helpers

def read_week(week: str) -> tuple[dict, dict | None]:
    data = json.loads((WEEKLY_DIR / f"{week}.input.json").read_text(encoding="utf-8"))
    article_path = WEEKLY_DIR / f"{week}.json"
    article = json.loads(article_path.read_text(encoding="utf-8")) if article_path.exists() else None
    return data, article


TOPIC_CODES = {"Business": "B", "Models & Research": "M", "Policy & Society": "P", "Products": "Pr",
               "Health & Science": "H", "Chips & Hardware": "C", "Thailand": "T", "General": "G"}
# Thai costs about 1.8 tokens a character against about 0.28 for English (calibrated on the 2026-11-22
# digest, measured at 59,125 tokens), so Thai titles get a shorter cap.
TITLE_CAP_EN, TITLE_CAP_TH = 90, 60
DIGEST_SOURCE = 14
PART_TOKENS = 20000  # each digest part must fit one Read call, which stops at 25,000 tokens
THAI_RE = re.compile(r"[฀-๿]")
SAME_STORY = 0.6  # trigram overlap; 0.5 merged different stocks in "X vs. Y" headlines on 2026-11-22
RISING_WORDS = 15
WORD_RE = re.compile(r"[a-z][a-z0-9+-]{3,}")
STOPWORDS = {"artificial", "intelligence", "with", "from", "that", "this", "will", "about", "what", "your", "their",
             "have", "after", "into", "more", "says", "said", "over", "than", "could", "would", "just", "year", "they",
             "here", "were", "been", "when", "where", "which", "while", "make", "makes", "using", "uses", "amid",
             "news", "first", "best", "today", "week", "it's", "does", "help", "helps", "most", "other", "some"}


def trim_title(title: str) -> str:
    """Drop a short trailing section tag (" | Thairath Money", " - news-update") and cap the length."""
    title = " ".join(title.split())
    head, sep, tail = max(title.rpartition(" | "), title.rpartition(" - "), key=lambda p: len(p[0]))
    if sep and len(tail) <= 25 and len(head) >= 20:
        title = head
    cap = TITLE_CAP_TH if THAI_RE.search(title) else TITLE_CAP_EN
    return title if len(title) <= cap else title[:cap - 1] + "…"


def group_stories(headlines: list[dict]) -> list[list[int]]:
    """Indexes of headlines grouped by story; a group's first index is the line the digest shows."""
    def grams(t: str) -> set[str]:
        s = re.sub(r"[\W_]+", "", t.lower())
        return {s[i:i + 3] for i in range(len(s) - 2)}

    groups: list[tuple[set[str], list[int]]] = []
    for i, h in enumerate(headlines):
        g = grams(h["title"])
        for first, members in groups:
            if g and first and len(g & first) / len(g | first) >= SAME_STORY:
                members.append(i)
                break
        else:
            groups.append((g, [i]))
    return [members for _, members in groups]


def rising_words(data: dict) -> list[tuple[str, float, float]]:
    """English words in titles whose count per saved day grew most against last week."""
    def per_day(headlines: list[dict], days: int) -> dict[str, float]:
        counts: dict[str, int] = {}
        for h in headlines:
            for w in set(WORD_RE.findall(h["title"].lower())) - STOPWORDS:
                counts[w] = counts.get(w, 0) + 1
        return {w: n / days for w, n in counts.items() if n >= 5} if days else {}

    now = per_day(data["headlines"], len(data["saved_days"]))
    before = per_day(data["previous"]["headlines"], len(data["previous"]["saved_days"]))
    ranked = sorted(now, key=lambda w: now[w] - before.get(w, 0), reverse=True)
    return [(w, now[w], before.get(w, 0.0)) for w in ranked[:RISING_WORDS]]


def estimate_tokens(text: str) -> float:
    thai = len(THAI_RE.findall(text))
    return (len(text) - thai) / 3.6 + thai / 0.56


def digest_lines(data: dict) -> list[str]:
    """The week compactly: rising words, one line per story grouped by day, then the briefs."""
    heads, prev = data["headlines"], data["previous"]
    lines = [
        f"Week {data['week_start']} to {data['days'][-1]}: {len(heads)} headlines from {len(data['saved_days'])} saved days. "
        f"Last week: {len(prev['headlines'])} headlines from {len(prev['saved_days'])} saved days.",
        "Rising words (headlines per saved day, this week then last week; English words only):",
        ", ".join(f"{w} {a:.1f} ({b:.1f})" for w, a, b in rising_words(data)),
        "Topics: " + " ".join(f"{code}={name}" for name, code in TOPIC_CODES.items()),
        "Stories by day, one line each: number topic source: title. \"+2: X, Y\" means outlets X and Y ran the same "
        "story. Long titles are cut with …. Cite stories by number in refs.",
    ]
    day = None
    for members in group_stories(heads):
        h = heads[members[0]]
        if h["date"] != day:
            day = h["date"]
            lines.append(f"== {date.fromisoformat(day).strftime('%a %m-%d')} ==")
        also = f" +{len(members) - 1}: {', '.join(heads[i]['source'][:DIGEST_SOURCE] for i in members[1:4])}" if len(members) > 1 else ""
        lines.append(f"{members[0] + 1} {TOPIC_CODES.get(h['category'], 'G')} {h['source'][:DIGEST_SOURCE]}: {trim_title(h['title'])}{also}")
    lines.append("Morning briefs of the week (context only):")
    lines += [f"{b['date'][5:]}: " + " / ".join(str(it.get("title_en")) for it in b["items"]) for b in data["briefs"]]
    return lines


def digest(week: str, prefix: str | None = None) -> None:
    write_parts(digest_lines(read_week(week)[0]), prefix)


def write_parts(lines: list[str], prefix: str | None) -> None:
    """Print the lines, or with a prefix write them as <prefix>-1.txt, -2.txt, ... that each fit one Read call."""
    if not prefix:
        print(chr(10).join(lines))
        return
    parts, part, size = [], [], 0.0
    for line in lines:
        cost = estimate_tokens(line) + 1
        if part and size + cost > PART_TOKENS:
            parts.append(part)
            part, size = [], 0.0
        part.append(line)
        size += cost
    parts.append(part)
    for n, part in enumerate(parts, 1):
        path = Path(f"{prefix}-{n}.txt")
        path.write_text(chr(10).join(part) + chr(10), encoding="utf-8")
        print(f"{path} ({len(part)} lines, about {estimate_tokens(chr(10).join(part)):,.0f} tokens)")


def check(week: str) -> int:
    """Validate the draft article the way the site will, and print the theme counts."""
    data, article = read_week(week)
    if not isinstance(article, dict):
        print(f"brief/weekly/{week}.json is missing or not a JSON object.")
        return 1
    built = build_week(article, data)
    if not built:
        print("The site would not show this article: a required field is missing or empty, "
              "no theme is valid, or no item cites a valid headline number.")
        return 1
    problems = []
    wanted_themes = article.get("themes") if isinstance(article.get("themes"), list) else []
    if len(built["themes"]) != len(wanted_themes):
        problems.append(f"{len(wanted_themes) - len(built['themes'])} theme(s) dropped (bad id, name or keywords).")
    for key in SECTIONS:
        raw = article.get("sections", {}).get(key, []) if isinstance(article.get("sections"), dict) else []
        if len(built["sections"][key]) != len(raw if isinstance(raw, list) else []):
            problems.append(f"sections.{key}: {len(raw)} written, {len(built['sections'][key])} kept.")
        if not built["sections"][key]:
            problems.append(f"sections.{key} is empty.")
        for i, it in enumerate(raw if isinstance(raw, list) else [], 1):
            if not isinstance(it, dict):
                continue
            problems += [f"sections.{key}[{i}].{k} is over {n} characters and would be cut."
                         for k, n in ITEM_LIMITS.items() if isinstance(it.get(k), str) and len(it[k].strip()) > n]
            if isinstance(it.get("refs"), list) and len(it["refs"]) > MAX_LINKS_PER_ITEM:
                problems.append(f"sections.{key}[{i}] cites {len(it['refs'])} headlines; the site shows only {MAX_LINKS_PER_ITEM}.")
    problems += [f"{k} is over {n} characters and would be cut."
                 for k, n in ARTICLE_LIMITS.items() if isinstance(article.get(k), str) and len(article[k].strip()) > n]
    size = (WEEKLY_DIR / f"{week}.json").stat().st_size
    if size > MAX_ARTICLE_BYTES:
        problems.append(f"The file is {size:,} bytes; the workflow refuses more than {MAX_ARTICLE_BYTES:,}. Shorten the text.")
    for t in built["themes"]:
        print(f"{t['id']}: daily {t['daily']} total {t['total']} avg {t['avg']} last week avg {t['prev_avg']}")
        if t["total"] < 3:
            problems.append(f"theme {t['id']} matches only {t['total']} headlines; widen its keywords.")
    for line in problems or ["OK: the site will show every theme and item."]:
        print(line)
    return 1 if problems else 0


if __name__ == "__main__":
    command = sys.argv[1] if len(sys.argv) > 1 else ""
    if command == "export":
        export()
    elif command == "digest" and len(sys.argv) in (3, 4):
        digest(sys.argv[2], sys.argv[3] if len(sys.argv) == 4 else None)
    elif command == "check" and len(sys.argv) == 3:
        sys.exit(check(sys.argv[2]))
    else:
        sys.exit("Usage: python weekly.py export | digest <week_start> [out_prefix] | check <week_start>")
