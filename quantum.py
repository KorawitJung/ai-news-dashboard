"""Quantum computing page: its own feeds and database, and the weekly analysis the Sunday routine writes.

The quantum news lives in data/quantum.db, apart from the AI news, so the AI pages and the AI archive
stay as they were. `python quantum.py export` runs after the routine pushes brief/weekly-request.json
and writes brief/quantum/<week_start>.input.json from that database. The routine reads it with
`digest` and writes brief/quantum/<week_start>.json, which load_analyses() checks before the site shows it.
"""

from __future__ import annotations

import json
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import news
import weekly

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "data" / "quantum.db"
QUANTUM_DIR = BASE_DIR / "brief" / "quantum"
LEARNING_PATH = BASE_DIR / "static" / "quantum-path.json"

FEEDS = [
    {"name": "Google News", "limit": 50,
     "url": "https://news.google.com/rss/search?q=%22quantum+computing%22+OR+%22quantum+computer%22+OR+%22quantum+computers%22+when:2d&hl=en-US&gl=US&ceid=US:en"},
    {"name": "The Quantum Insider", "url": "https://thequantuminsider.com/feed/"},
    {"name": "Quantum Computing Report", "url": "https://quantumcomputingreport.com/feed/"},
    {"name": "ScienceDaily", "limit": 20, "url": "https://www.sciencedaily.com/rss/computers_math/quantum_computers.xml"},
    {"name": "Hacker News", "url": "https://hnrss.org/newest?q=quantum&points=100"},
    {"name": "Google News TH", "category": "Thailand", "limit": 15,
     "url": "https://news.google.com/rss/search?q=%E0%B8%84%E0%B8%A7%E0%B8%AD%E0%B8%99%E0%B8%95%E0%B8%B1%E0%B8%A1+when:3d&hl=th&gl=TH&ceid=TH:th"},
]

# Same rule as the AI page: the topic with the most keyword hits wins.
CATEGORIES = {
    "Hardware": r"\b(qubits?|superconduct\w*|trapped[- ]ions?|ion[- ]traps?|neutral[- ]atoms?|photonic\w*|topological|majorana|spin qubits?|chips?|processors?|cryogenic\w*|dilution|fabricat\w*|willow|heron|nighthawk|cryostats?|hardware)\b",
    "Research": r"\b(error[- ]correct\w*|logical qubits?|fault[- ]toleran\w*|algorithms?|researchers?|physicists?|scientists?|study|studies|paper|journal|nature|science|experiment\w*|entangle\w*|simulat\w*|advantage|supremacy|breakthrough|theor\w*|universit\w*|laborator\w*|arxiv)\b",
    "Business": r"\b(funding|raises?|raised|invest\w*|valuation|ipo|spac|stocks?|shares?|revenue|earnings|acqui\w+|merger|deals?|contracts?|partners?\w*|startups?|ionq|rigetti|d-wave|quantinuum|psiquantum|billions?|millions?|market\w*|ceo|customers?)\b",
    "Security & PQC": r"\b(post-quantum|pqc|quantum[- ]safe|quantum[- ]resistant|encrypt\w*|cryptograph\w*|decrypt\w*|rsa|ecc|nist|q-day|harvest|bitcoin|crypto\w*|blockchain|ethereum|cyber\w*|security|hackers?)\b",
    "Policy": r"\b(governments?|national|strategy|congress|senate|bills?|laws?|policy|policies|darpa|department|ministry|defen[cs]e|military|export|sanctions?|china|eu|european|white house|federal|initiative)\b",
    "Applications": r"\b(drugs?|pharma\w*|chemistry|chemical|materials?|batter(y|ies)|finance|financial|banks?|logistics|optimi[sz]\w*|machine learning|sensing|sensors?|navigation|cloud|use cases?|applications?|energy|climate)\b",
}
RULES = {name: re.compile(pattern, re.I) for name, pattern in CATEGORIES.items()}
TOPICS = (*CATEGORIES, "Thailand", "General")
TOPIC_CODES = {"Hardware": "H", "Research": "R", "Business": "B", "Security & PQC": "S", "Policy": "P",
               "Applications": "A", "Thailand": "T", "General": "G"}

PAGE_DAYS = 14
SECTIONS = ("progress", "business", "watch")
MAX_WEEKS = 26
MAX_ITEMS_PER_SECTION = 3
MAX_LEARN = 3
MAX_LINKS_PER_ITEM = weekly.MAX_LINKS_PER_ITEM
ARTICLE_LIMITS = {"title_th": 200, "title_en": 200, "intro_th": 3000, "intro_en": 3000}
ITEM_LIMITS = {"title_th": 200, "body_th": 2000, "title_en": 200, "body_en": 2000}
WEEK_FILE_RE = weekly.WEEK_FILE_RE


def refresh() -> dict:
    return news.refresh(FEEDS, DB_PATH, RULES)


def get_articles(days: int = PAGE_DAYS) -> list[dict]:
    return news.get_articles(days, DB_PATH)


def stage_ids() -> set[str]:
    try:
        return {s["id"] for s in json.loads(LEARNING_PATH.read_text(encoding="utf-8"))["stages"]}
    except (OSError, ValueError, KeyError, TypeError):
        return set()


# --------------------------------------------------------------------------- export (workflow)

def week_headlines(start: date) -> list[dict]:
    """Headlines published in the Sunday-to-Saturday week, by the local date of the machine (Bangkok)."""
    days = set(weekly.week_dates(start))
    since = datetime.combine(start - timedelta(days=1), datetime.min.time(), timezone.utc).isoformat()
    with news.connect(DB_PATH) as conn:
        rows = conn.execute("SELECT title, source, category, url, published FROM articles WHERE published >= ? "
                            "ORDER BY published", (since,)).fetchall()
    out = []
    for r in rows:
        day = datetime.fromisoformat(r["published"]).astimezone().date().isoformat()
        if day in days:
            out.append({"date": day, "title": r["title"][:weekly.MAX_TITLE], "source": r["source"],
                        "category": r["category"], "url": r["url"]})
    return out


def count_topics(headlines: list[dict]) -> dict[str, int]:
    return {t: sum(h["category"] == t for h in headlines) for t in TOPICS}


def export() -> Path:
    today = datetime.now().astimezone().date()
    requested, start = weekly.read_request(today)
    headlines = week_headlines(start)
    previous = week_headlines(start - timedelta(days=7))
    data = {
        "requested": requested,
        "generated": datetime.now().astimezone().isoformat(timespec="seconds"),
        "week_start": start.isoformat(),
        "days": weekly.week_dates(start),
        "headlines": headlines,
        "previous": {"week_start": (start - timedelta(days=7)).isoformat(), "count": len(previous),
                     "topics": count_topics(previous)},
    }
    QUANTUM_DIR.mkdir(parents=True, exist_ok=True)
    path = QUANTUM_DIR / f"{start.isoformat()}.input.json"
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {len(headlines)} quantum headlines to {path}")
    return path


# --------------------------------------------------------------------------- load (site build)

def clean_items(raw: object, headlines: list[dict], limit: int, stages: set[str] | None = None) -> list[dict]:
    """Items cite headlines by their number in the digest (#1 is headlines[0]). Learn items also name a stage."""
    items = []
    for it in raw if isinstance(raw, list) else []:
        text = weekly._text(it, ITEM_LIMITS) if isinstance(it, dict) else None
        refs = it.get("refs") if text else None
        nums = [n for n in dict.fromkeys(refs) if type(n) is int and 1 <= n <= len(headlines)] if isinstance(refs, list) else []
        if not nums or (stages is not None and it.get("stage") not in stages):
            continue
        links = [{k: headlines[n - 1][k] for k in ("url", "title", "source")} for n in nums[:MAX_LINKS_PER_ITEM]]
        items.append({**text, **({"stage": it["stage"]} if stages is not None else {}), "links": links})
        if len(items) == limit:
            break
    return items


def build_week(article: dict, data: dict, stages: set[str]) -> dict | None:
    head = weekly._text(article, ARTICLE_LIMITS)
    if not head or not isinstance(article.get("generated"), str):
        return None
    heads = data["headlines"]
    raw = article.get("sections") if isinstance(article.get("sections"), dict) else {}
    sections = {k: clean_items(raw.get(k), heads, MAX_ITEMS_PER_SECTION) for k in SECTIONS}
    if not any(sections.values()):
        return None
    now, before = count_topics(heads), data["previous"]["topics"]
    return {
        **head,
        "week_start": data["week_start"], "week_end": data["days"][-1],
        "generated": article["generated"][:40], "model": str(article.get("model", ""))[:60],
        "headline_count": len(heads), "prev_count": data["previous"]["count"],
        "topics": [{"category": t, "count": now[t], "prev": before.get(t, 0)} for t in TOPICS if now[t] or before.get(t)],
        "sections": sections,
        "learn": clean_items(article.get("learn"), heads, MAX_LEARN, stages),
    }


def load_analyses() -> list[dict]:
    """Every published week, newest first."""
    weeks, stages = [], stage_ids()
    for path in sorted(QUANTUM_DIR.glob("*.json"), reverse=True):
        if not WEEK_FILE_RE.fullmatch(path.stem):
            continue
        try:
            article = json.loads(path.read_text(encoding="utf-8"))
            data = json.loads((QUANTUM_DIR / f"{path.stem}.input.json").read_text(encoding="utf-8"))
            week = build_week(article, data, stages) if isinstance(article, dict) else None
        except (OSError, ValueError, KeyError, TypeError):
            week = None
        if week:
            weeks.append(week)
        if len(weeks) == MAX_WEEKS:
            break
    return weeks


# --------------------------------------------------------------------------- routine helpers

def read_week(week: str) -> tuple[dict, dict | None]:
    data = json.loads((QUANTUM_DIR / f"{week}.input.json").read_text(encoding="utf-8"))
    article_path = QUANTUM_DIR / f"{week}.json"
    article = json.loads(article_path.read_text(encoding="utf-8")) if article_path.exists() else None
    return data, article


def digest_lines(data: dict) -> list[str]:
    heads, prev = data["headlines"], data["previous"]
    now = count_topics(heads)
    lines = [
        f"Quantum computing week {data['week_start']} to {data['days'][-1]}: {len(heads)} headlines. Last week: {prev['count']}.",
        "Headlines per topic, this week (last week): " + ", ".join(f"{t} {now[t]} ({prev['topics'].get(t, 0)})" for t in TOPICS),
        "Topic codes: " + " ".join(f"{code}={name}" for name, code in TOPIC_CODES.items()),
        "Stories by day, one line each: number topic source: title. \"+2: X, Y\" means outlets X and Y ran the same "
        "story. Long titles are cut with …. Cite stories by number in refs.",
        "Learning stages (use one id in each learn item): " + ", ".join(sorted(stage_ids())),
    ]
    day = None
    for members in weekly.group_stories(heads):
        h = heads[members[0]]
        if h["date"] != day:
            day = h["date"]
            lines.append(f"== {date.fromisoformat(day).strftime('%a %m-%d')} ==")
        also = (f" +{len(members) - 1}: {', '.join(heads[i]['source'][:weekly.DIGEST_SOURCE] for i in members[1:4])}"
                if len(members) > 1 else "")
        lines.append(f"{members[0] + 1} {TOPIC_CODES.get(h['category'], 'G')} {h['source'][:weekly.DIGEST_SOURCE]}: "
                     f"{weekly.trim_title(h['title'])}{also}")
    return lines


def check(week: str) -> int:
    """Validate the draft analysis the way the site will."""
    data, article = read_week(week)
    if not isinstance(article, dict):
        print(f"brief/quantum/{week}.json is missing or not a JSON object.")
        return 1
    built = build_week(article, data, stage_ids())
    if not built:
        print("The site would not show this analysis: a required field is missing or empty, "
              "or no section item cites a valid headline number.")
        return 1
    problems = []
    groups = {**(article.get("sections") if isinstance(article.get("sections"), dict) else {}), "learn": article.get("learn")}
    for key, raw in groups.items():
        raw = raw if isinstance(raw, list) else []
        kept = built["learn"] if key == "learn" else built["sections"].get(key, [])
        if key not in (*SECTIONS, "learn"):
            problems.append(f"sections.{key} is not a section the site shows ({', '.join(SECTIONS)}).")
            continue
        if len(kept) != len(raw):
            problems.append(f"{key}: {len(raw)} written, {len(kept)} kept (bad refs, missing text"
                            f"{', or a stage that is not in the learning path' if key == 'learn' else ''}, or too many).")
        for i, it in enumerate(raw, 1):
            if not isinstance(it, dict):
                continue
            problems += [f"{key}[{i}].{k} is over {n} characters and would be cut."
                         for k, n in ITEM_LIMITS.items() if isinstance(it.get(k), str) and len(it[k].strip()) > n]
            if isinstance(it.get("refs"), list) and len(it["refs"]) > MAX_LINKS_PER_ITEM:
                problems.append(f"{key}[{i}] cites {len(it['refs'])} headlines; the site shows only {MAX_LINKS_PER_ITEM}.")
    if not built["learn"]:
        problems.append("learn is empty.")
    problems += [f"{k} is over {n} characters and would be cut."
                 for k, n in ARTICLE_LIMITS.items() if isinstance(article.get(k), str) and len(article[k].strip()) > n]
    size = (QUANTUM_DIR / f"{week}.json").stat().st_size
    if size > weekly.MAX_ARTICLE_BYTES:
        problems.append(f"The file is {size:,} bytes; the workflow refuses more than {weekly.MAX_ARTICLE_BYTES:,}.")
    print(f"{built['headline_count']} headlines this week, {built['prev_count']} last week.")
    for t in built["topics"]:
        print(f"{t['category']}: {t['count']} (last week {t['prev']})")
    for line in problems or ["OK: the site will show every item."]:
        print(line)
    return 1 if problems else 0


if __name__ == "__main__":
    command = sys.argv[1] if len(sys.argv) > 1 else ""
    if command == "refresh":
        print(refresh())
    elif command == "export":
        export()
    elif command == "digest" and len(sys.argv) in (3, 4):
        weekly.write_parts(digest_lines(read_week(sys.argv[2])[0]), sys.argv[3] if len(sys.argv) == 4 else None)
    elif command == "check" and len(sys.argv) == 3:
        sys.exit(check(sys.argv[2]))
    else:
        sys.exit("Usage: python quantum.py refresh | export | digest <week_start> [out_prefix] | check <week_start>")
