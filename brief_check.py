"""Check brief/summary.json before the routine publishes it: `python brief_check.py`.

A story may run again in the evening brief of the same day, but never on a later day. The links of
earlier days are already missing from brief/articles.json, so any link that is not in it is a problem.
The same story from another outlet has another link, so headlines are compared as well.

Standard library only, because the routine runs it without installing requirements.txt.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

BRIEF_DIR = Path(__file__).resolve().parent / "brief"
FIELDS = ("title_th", "summary_th", "title_en", "summary_en", "url", "source")
# Share of words two headlines have in common. Measured on the briefs of 20 Nov to 14 Dec 2026: from 0.5
# up nearly every pair was the same story, and below that old and new stories mix, so the routine decides.
SAME_STORY = 0.5
MAYBE_SAME_STORY = 0.2
STOPWORDS = set("the and for with its that from into over after has have will are was can says say new may how why".split())


def words(title: str) -> set[str]:
    return set(re.findall(r"[a-z0-9]{3,}", title.lower())) - STOPWORDS


def similarity(a: str, b: str) -> float:
    mine, other = words(a), words(b)
    return len(mine & other) / len(mine | other) if mine and other else 0.0


def check(brief: dict, brief_input: dict) -> tuple[list[str], list[str]]:
    """Return the problems that block publishing, and the headline pairs the routine must judge."""
    problems, review = [], []
    articles = {a["url"]: a for a in brief_input["articles"]}
    items = brief.get("items")
    if not isinstance(items, list) or not 3 <= len(items) <= 5:
        return ["items must be a list of 3 to 5 stories"], []
    for field in ("generated", "model"):
        if not isinstance(brief.get(field), str):
            problems.append(f"{field} is missing")

    seen = set()
    for n, item in enumerate(items, 1):
        missing = [f for f in FIELDS if not isinstance(item, dict) or not isinstance(item.get(f), str) or not item[f].strip()]
        if missing:
            problems.append(f"item {n}: empty or missing {', '.join(missing)}")
            continue
        if item["url"] not in articles:
            problems.append(f"item {n}: url is not in articles.json, so it is mistyped or ran in an earlier day's brief")
        if item["url"] in seen:
            problems.append(f"item {n}: url is used twice")
        seen.add(item["url"])
        for day, titles in brief_input.get("past_briefs", {}).items():
            for title in titles:
                score = similarity(item["title_en"], title)
                line = f"item {n}: \"{item['title_en']}\" against {day}: \"{title}\""
                if score >= SAME_STORY:
                    problems.append(f"{line}. Same story; replace it")
                elif score >= MAYBE_SAME_STORY:
                    review.append(line)

    if any(a.get("china") for a in articles.values()) and not any(articles.get(u, {}).get("china") for u in seen):
        review.append("no China story: allowed only if every article with china true repeats an earlier day's brief")
    return problems, review


def main() -> int:
    brief = json.loads((BRIEF_DIR / "summary.json").read_text(encoding="utf-8"))
    brief_input = json.loads((BRIEF_DIR / "articles.json").read_text(encoding="utf-8"))
    problems, review = check(brief, brief_input)
    for line in problems:
        print("PROBLEM", line)
    for line in review:
        print("REVIEW", line)
    print("Fix every PROBLEM and run again." if problems else "OK: no blocking problem.")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
