# Brief rules

The morning and evening brief routines both read this file after `brief/articles.json` is fresh. Change a rule here and both follow it from their next run. Only the owner changes this file; the routines never do.

## 1. Read the input

`brief/articles.json` has this shape:

{"generated": ISO-8601 timestamp, "articles": [{"title", "source", "summary", "url", "coverage", "published", "china", "top"}], "brief_urls": [...], "past_briefs": {"YYYY-MM-DD": [headlines]}}

- `articles`: the only place to pick stories from. If it is empty, reply that the input is empty and stop.
- `coverage`: how many outlets ran a similar headline.
- `china`: true when the headline names China or a Chinese company. It may be missing in older input.
- `top`: true for the stories in the site's Top stories section, at most 3. It may be missing in older input.
- `past_briefs`: the English headlines of the briefs of earlier days, newest first, without today's. Only for comparing.
- `brief_urls`: keeps the previous brief valid on the site. It is not input.

## 2. Pick 5 stories

Pick the 5 most significant AI stories for a reader in Thailand. Prefer stories with higher coverage. If several articles cover the same story, merge them into one item and use the URL of the most informative one. Use only the given articles; add no facts that are not in them. No hype or marketing language.

**Top stories first.** Start from the articles with `top` true: the owner follows the Top stories section and wants those stories summarised here. Use each of them unless it repeats a brief of an earlier day, is not about AI or technology, or tells the same event as another item. Fill the remaining places with the other articles. A top story about China counts as the China story below.

**No repeats from earlier days.** Never pick a story that a brief of an earlier day already told. Compare every candidate with all headlines in `past_briefs`: the same event is a repeat even when another outlet, another link, other wording or another language tells it. A later event in a running story is not a repeat, such as a ruling after a lawsuit or a launch after a rumour, but then the headline and summary must lead with what is new. When in doubt, pick another story. Repeating a story from a brief of today is allowed. This rule comes before the Top stories and China rules.

**At least 1 China story.** At least 1 of the 5 must be about China. Choose it from the articles with `china` true, or, if no article has that field, from those clearly about China. Prefer a story about Chinese AI, then one about other Chinese technology or innovation such as chips, robots, batteries, electric vehicles or space, and only then US-China politics. This one place may go to a technology story that is not about AI; the other 4 stay AI stories, except top stories about technology. Place it by significance, not always last. If no article is about China, or all of them repeat an earlier day's brief, write the brief without one and say so in the final reply.

**Evening brief only.** Read the current `brief/summary.json` before you overwrite it: it normally holds this morning's brief. Prefer stories that were not in it, unless a story has clearly moved on. Its China story should not be the morning's, unless that is the only one or has clearly moved on. A top story comes before both preferences, even when the morning brief had it.

## 3. Write the brief

Write `brief/summary.json` (UTF-8, Thai as raw characters, not \u escapes) with exactly this shape:

{"generated": "<now as ISO-8601 with +07:00 offset, from `TZ=Asia/Bangkok date -Iseconds`>", "model": "claude-sonnet-5-5 (routine)", "items": [{"title_th": "short headline in natural Thai, the way a Thai journalist writes; keep product and company names in English", "summary_th": "one or two Thai sentences on what happened and why it matters", "title_en": "the same headline in concise English", "summary_en": "the same summary in concise English, saying no more than the Thai", "url": "copied exactly from articles.json", "source": "that article's source, as given"}]}

Use 5 items (at least 3 if fewer distinct stories exist).

## 4. Check it

Run `python3 brief_check.py`.

- Fix every line that starts with PROBLEM, by replacing the story where it says so. Never reword a headline to get past the check.
- For every line that starts with REVIEW, decide by the rules above whether it is the same event, and replace the story if it is.
- Run it again after every change until it prints OK and every REVIEW line is settled.
- If fewer than 3 stories are left that are not repeats, do not commit a brief; say so in your reply and stop.

## 5. Final reply

The brief itself, readable in chat. For each item: the Thai title as a markdown link to its url, the Thai summary, then the English title and summary on the next lines, then the source. After the items:

- one line for each REVIEW line you kept, with the reason it is not a repeat
- one line for each article with `top` true that you left out, with the reason
- one last line giving REQ, the `generated` time of the articles you used, and whether the push to main succeeded
