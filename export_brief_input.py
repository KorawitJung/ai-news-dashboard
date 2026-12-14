"""Write the day's top stories to brief/articles.json for the Claude Code routine.

The routine reads this file each morning, writes brief/summary.json, and pushes it.
"""

from __future__ import annotations

import json
import subprocess
from datetime import date, datetime, timedelta, timezone

import app
import news

MAX_ARTICLES = 40
CHINA_SLOTS = 8  # every brief carries a China story, so the input always offers a choice of them
PAST_DAYS = 14  # how far back the routine compares headlines; links are compared with every brief ever
BANGKOK = timezone(timedelta(hours=7))
FIELDS = ("title", "source", "summary", "url", "coverage", "published", "china", "top")


def _git(*args: str) -> str:
    return subprocess.run(["git", *args], cwd=news.BASE_DIR, capture_output=True, check=True, encoding="utf-8").stdout


def brief_history() -> list[tuple[date, list[dict]]]:
    """Every published brief, newest first, as (Bangkok day, items). Git keeps each version of summary.json."""
    briefs = []
    for line in _git("log", "--format=%H %cI", "--", "brief/summary.json").splitlines():
        commit, committed = line.split()
        try:
            items = json.loads(_git("show", f"{commit}:brief/summary.json"))["items"]
            items = [i for i in items if isinstance(i["url"], str) and isinstance(i["title_en"], str)]
        except (ValueError, KeyError, TypeError):
            continue  # the routine wrote a malformed brief, which the site did not show either
        briefs.append((datetime.fromisoformat(committed).astimezone(BANGKOK).date(), items))
    return briefs


def urls_before(day: date, history: list[tuple[date, list[dict]]]) -> set[str]:
    return {i["url"] for shown, items in history if shown < day for i in items}


def past_briefs(today: date, history: list[tuple[date, list[dict]]]) -> dict[str, list[str]]:
    """Headlines of earlier days by day, newest first. Today's are left out: the evening may repeat the morning."""
    titles: dict[str, list[str]] = {}
    for shown, items in history:
        if today - timedelta(days=PAST_DAYS) <= shown < today:
            titles.setdefault(shown.isoformat(), []).extend(i["title_en"][:200] for i in items)
    return {day: list(dict.fromkeys(day_titles)) for day, day_titles in titles.items()}


def pick_articles(articles: list[dict], top: set[int]) -> list[dict]:
    """Top stories, then China technology stories, then the rest by coverage."""
    china = set(app.pick_china(articles, list(top), CHINA_SLOTS))
    # The brief is about AI. The China feed covers all technology, so it only fills the China slots.
    rest = [a for a in articles if a["id"] not in china | top and a["feed"] != "Google News China"]
    rest.sort(key=lambda a: (a["coverage"], a["published"]), reverse=True)
    picked = [a for a in articles if a["id"] in top] + [a for a in articles if a["id"] in china] + rest
    return [{field: a[field] for field in FIELDS} for a in ({**a, "top": a["id"] in top} for a in picked[:MAX_ARTICLES])]


def published_brief_urls(history: list[tuple[date, list[dict]]]) -> list[str]:
    """Links of the brief on the site that were on the previous allow-list.

    The site only shows brief links found in this file, so without them a new
    input file would hide the current brief until the routine writes the next one.
    A link that already ran on a day before the brief's own day is dropped, so the site hides that story.
    """
    try:
        old = json.loads(news.ARTICLES_PATH.read_text(encoding="utf-8"))
        allowed = {a["url"] for a in old["articles"]} | set(old.get("brief_urls", []))
        items = json.loads(news.SUMMARY_PATH.read_text(encoding="utf-8"))["items"]
        allowed -= urls_before(history[0][0], history) if history else set()
        return [i["url"] for i in items if i.get("url") in allowed]
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return []


def main() -> None:
    today, history = datetime.now(BANGKOK).date(), brief_history()
    articles = news.get_articles(1)
    app.add_coverage(articles)
    top = set(app.pick_featured(articles))  # the same three the site shows
    shown = urls_before(today, history)
    brief_input = {
        "generated": datetime.now().astimezone().isoformat(timespec="seconds"),
        "articles": pick_articles([a for a in articles if a["url"] not in shown], top),
        "brief_urls": published_brief_urls(history),
        "past_briefs": past_briefs(today, history),
    }
    news.ARTICLES_PATH.parent.mkdir(parents=True, exist_ok=True)
    news.ARTICLES_PATH.write_text(json.dumps(brief_input, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Wrote {len(brief_input['articles'])} articles to {news.ARTICLES_PATH}")


if __name__ == "__main__":
    main()
