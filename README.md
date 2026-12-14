# AI Daily

A Python dashboard of the day's AI news. It pulls headlines from about a dozen public RSS feeds, sorts them into topics, and updates every morning.

**Open the live dashboard: https://korawitjung.github.io/ai-news-dashboard/**

It works from any device and updates itself each morning, with a Thai and English brief written by Claude.

## Run it on your own computer

Double-click **`start_dashboard.bat`**. The first run sets up a virtual environment. The dashboard then opens at <http://127.0.0.1:5050>.

That address points at your own computer, not at GitHub. It only works on the computer running `start_dashboard.bat`, while that window stays open.

To run it by hand:

```bash
py -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python app.py
```

## Morning updates

There are two ways it stays fresh, and you can use both:

1. **While `app.py` is running**, it refreshes at 07:00 each day. If the computer was asleep at 07:00, it refreshes as soon as it wakes up. An open browser tab picks up new stories automatically.
2. **Windows Task Scheduler** fetches news at 07:00 even when the dashboard isn't open, so stories are ready when you start it:

   ```powershell
   .\install_morning_task.ps1                 # daily fetch at 07:00
   .\install_morning_task.ps1 -Time 06:30     # different time
   .\install_morning_task.ps1 -StartAtLogon   # also start the dashboard when you sign in
   .\install_morning_task.ps1 -Uninstall      # remove the tasks
   ```

   Each run adds a line to `data/update.log`.

To change the in-app refresh time, set environment variables before starting: `NEWS_REFRESH_HOUR=6`, `NEWS_REFRESH_MINUTE=30`, `NEWS_PORT=5050`.

## How the daily updates work (no PC needed)

Two services work together. A Claude Code routine runs in the cloud on your Claude plan, so there is no API key and no separate bill. A GitHub Actions workflow (`.github/workflows/daily.yml`) fetches the news and publishes the site to GitHub Pages.

The routine is the clock. GitHub's own schedules started about four hours late in testing, while the routine fires within a few minutes of its time. A push to the repository starts the workflow within seconds, so the routine starts each step with a push.

The site updates twice a day, at 06:40 and 21:00 Bangkok time, each with a new Thai and English brief. Each update goes like this (morning times shown):

| Time | Who | What happens |
|---|---|---|
| 06:40 | Claude routine | Clones the repository. Stops here if today's brief is already published. Otherwise writes the request time to `brief/request.json` and pushes it. |
| 06:41 | GitHub workflow | The push starts it. It fetches every feed into `data/news.db`, writes the top 40 stories of the last 24 hours to `brief/articles.json` and commits that file, then rebuilds and publishes the site. The news on the site is now fresh. |
| 06:42 | Claude routine | Has been checking every 20 seconds. Once `brief/articles.json` is newer than its request, it picks the five biggest AI stories, writes them in Thai with English under each to `brief/summary.json`, checks the file, and pushes it. |
| 06:45 | GitHub workflow | The push starts it again. It fetches the news once more and publishes the site with the new brief. |

The news and the brief are normally live by about 06:50. The routine can start a few minutes late, so allow until 07:00.

**Evening update.** A second routine, **AI Daily evening brief (TH/EN)**, does the same at 21:00 and is normally live by about 21:10. It only stops early if a brief was already written after 20:55 that day, so the morning brief never blocks it. It prefers stories that weren't in the morning brief. The site heading says *Morning brief* or *Evening brief* depending on when the brief was written.

**Weekly trends.** A third routine, **AI Daily weekly trends (TH/EN)**, runs every Sunday at 09:30 and covers the week from the Sunday before through Saturday. It reads the week from the [news archive](https://korawitjung.github.io/ai-news-archive-site/), which saves every headline of the dashboard each day with that morning's brief. The archive's daily capture lands anywhere from 05:00 to 18:30, so Sunday itself waits for the next week.

| Time | Who | What happens |
|---|---|---|
| 09:30 | Claude routine | Stops if this week's article is already published. Otherwise pushes `brief/weekly-request.json` with the week's Sunday. |
| 09:31 | GitHub workflow | Reads that week and the week before from the archive and commits `brief/weekly/<week>.input.json`. |
| 09:32 | Claude routine | Reads the week with `python weekly.py digest <week> /tmp/digest`, which writes the headlines in parts of about 20,000 tokens each so one Read call takes a whole part. Repeated stories are one line with the other outlets noted, and a list of words that rose against the week before comes first. Picks 5 to 8 themes with keywords, writes an intro and items under *Interesting*, *Concerning* and *Watch out*, each citing headlines by number. Checks the file with `python weekly.py check <week>`, then pushes `brief/weekly/<week>.json`. |
| 09:40 | GitHub workflow | Publishes the site with the article. |

The section sits at the bottom of the main page, with a link to it under the greeting. A week picker shows earlier weeks. The site draws three graphs: each theme's headlines per day, this week against last week, and every headline per day by topic. The routine only supplies the keywords: the site counts which headline titles contain them, so the AI can't make the numbers up.

**Quantum computing page.** `quantum.html` has its own news, a weekly analysis and a learning path for business readers. Its feeds (Google News in English and Thai, The Quantum Insider, Quantum Computing Report, ScienceDaily, Hacker News) are fetched with the AI news but stored apart, in `data/quantum.db`, so the AI pages and the archive don't change. When the Sunday routine pushes `brief/weekly-request.json`, the workflow also runs `python quantum.py export`, which commits that week's quantum headlines as `brief/quantum/<week>.input.json`. After pushing the AI article, the same routine reads them with `python quantum.py digest`, writes `brief/quantum/<week>.json` (technology progress, business, risks to watch, and what to learn from the week's news, each linked to a learning stage), checks it with `python quantum.py check <week>`, and pushes it. Doing this in the same session saves the cost of a second routine. The learning path itself is fixed text in `static/quantum-path.json`; nothing regenerates it. Ticks for finished stages are kept in the browser.

**Midday refresh.** The workflow also has a GitHub schedule at 11:13. GitHub often starts it later. It only adds newer stories, and the brief stays on the site.

**The brief stays until the next one.** Every run writes a new `brief/articles.json`. It keeps the links of the brief on the site in `brief_urls`, so a later run never hides the brief.

**Run it by hand.**

- *News only:* open the **Actions** tab, pick **Daily AI news**, and click **Run workflow**. On the published site, the refresh button links to this page.
- *News and brief:* open <https://claude.ai>, go to **Code**, then **Routines**, open **AI Daily morning brief (TH/EN)** or **AI Daily evening brief (TH/EN)**, and click **Run now**. If that brief is already published, the routine does nothing.
- *Weekly trends:* do the same with **AI Daily weekly trends (TH/EN)**. It writes the most recent full Sunday-to-Saturday week, or does nothing if that week is already published.

**Set it up from scratch.**

1. Push this folder to a GitHub repository named `ai-news-dashboard`.
2. In the repository, open **Settings > Pages** and set **Source** to **GitHub Actions**.
3. Install the Claude GitHub App on this repository only, so the routine can push.
4. Create the routines at <https://claude.ai/code/routines>. A brief routine's prompt covers the pushes and the wait for fresh news, then tells Claude to follow `brief/RULES.md`.

## When something goes wrong

Check the site first, then follow the row that matches.

| What you see on the site | What it means | What to do |
|---|---|---|
| Fresh news and today's brief | Everything worked. | Nothing. |
| The brief is from yesterday, the news is old | The routine didn't run, or its push of `brief/request.json` failed. | Open the routine's latest run under **Code > Routines**. Its last message says what went wrong. Click **Run now** to try again. |
| The brief is from yesterday, the news is new | The news fetch worked but the routine stopped before writing the brief. The routine waits 15 minutes for news, then gives up. | Read the routine's last message. Then click **Run now**. |
| Nothing changed at all | The workflow failed, or GitHub Pages didn't publish. | Open the **Actions** tab. A red run shows which step failed. Click **Re-run jobs**. |
| No new weekly article on Sunday | The weekly routine didn't run, the archive was unreachable, or the routine stopped. | Open the weekly routine's latest run. If the Actions run failed at `python weekly.py export`, the archive site was down: click **Run now** later. |
| A red run with "A push may change only…" | A push changed a file the routine may not touch, so the workflow refused to build. | Look at that commit. If you made it yourself, that's expected: start a run with **Run workflow**. If you didn't, check who made it. |

The routine also sends a notification to your phone when it gives up, if notifications are on for your Claude account.

## Security

News text comes from public RSS feeds, so anyone can write it. The project treats it as untrusted.

- **The site escapes news text.** Titles, summaries and sources are shown as plain text, never run as HTML.
- **The brief is checked before it is shown.** The routine reads news text, so a news item could try to trick it. `app.py` keeps only brief items whose link is one of the day's articles in `brief/articles.json`. It drops items with missing fields, cuts long text, and shows at most five.
- **The weekly article is checked too.** `weekly.py` keeps only well-formed fields, items that cite a headline number from that week's input, and at most 8 themes and 4 items per heading. It counts the graph numbers itself.
- **The workflow only builds pushes from the routines' files.** If a push changes any file other than `brief/request.json`, `brief/summary.json`, `brief/weekly-request.json`, `brief/weekly/<date>.json` and `brief/quantum/<date>.json`, or a request file is over 1 KB or another file over 64 KB, the run stops before anything is built or published. The routines can't write the `.input.json` files the workflow makes.
- **That check has a limit.** A push that edits the workflow file itself runs its own edited workflow, so the check can't stop it. GitHub permissions are the real limit. Install the Claude GitHub App on this repository only. Protect `main` with a ruleset. Turn on two-factor authentication for your GitHub account.
- **Versions are pinned.** `requirements.txt` lists exact versions of every Python package. Each GitHub Action is pinned to a fixed commit.
- **The local app only answers on 127.0.0.1.** It rejects requests that use any other host name, and the refresh button needs a JSON request. Another website open in your browser can't use it.

## Features

- **Top stories**: three featured cards, ranked by how many outlets ran the story, recency, and whether there's an image. At most one is about China, which has its own section. The briefs start from these stories
- **Topic filters**: Models & Research, Business, Policy & Society, Products, Health & Science, Chips & Hardware, Thailand
- **China tech & innovation**: six China technology stories under Top stories, and a China filter that combines with any topic. A story counts when its headline names China or a Chinese company
- **Search**: press `/` to jump to the search box. Click a trending term or outlet to search for it
- **Today / 3 days / Week** time range
- **"N outlets" badge** on stories that many publishers are covering
- **Save for later** and read tracking, kept in your browser
- **Dark mode** that follows your system setting and remembers your choice
- Works on phone-sized screens too

## Files

| File | What it does |
|---|---|
| `news.py` | Feed list, fetching, topic tagging, SQLite storage (`data/news.db`, keeps 30 days) |
| `app.py` | Flask server, JSON API, morning scheduler, top-story ranking |
| `update_news.py` | Fetches once and exits (used by Task Scheduler) |
| `quantum.py` | Quantum page: feeds and topic rules, `data/quantum.db`, the week's input for the routine (`export`), its digest (`digest`), the check of the routine's analysis (`check`), and the analysis data for the site |
| `static/quantum-path.json` | The quantum learning path: 7 stages with terms, why they matter to a business, a self-test and links, plus a checklist for reading quantum news |
| `weekly.py` | Weekly trends: reads a week from the news archive (`export`), writes it for the routine in Read-sized parts (`digest`), checks the routine's article (`check`), and builds the section's data and counts for the site |
| `export_brief_input.py` | Writes 40 stories to `brief/articles.json` for the Claude Code routine: the Top stories, up to 8 about Chinese technology, the rest the day's top AI stories. Each brief carries at least one China story. It leaves out every link that ran in a brief on an earlier day, and lists the headlines of the last 14 days' briefs for the routine to compare with |
| `brief_check.py` | The routine runs it before it publishes a brief. It blocks a story that ran on an earlier day and prints similar headlines for the routine to judge. The evening brief may repeat that morning's stories |
| `brief/RULES.md` | What both brief routines follow: which stories to pick, the format, the checks and the final reply. Edit it to change the briefs; the routines read it on their next run |
| `CLAUDE.md` | Notes for Claude Code chats that work on this project |
| `brief/quantum/` | Per week: `<week>.input.json` (the week's quantum headlines, written by the workflow) and `<week>.json` (the analysis the weekly routine writes) |
| `brief/weekly/` | Per week: `<week>.input.json` (the week's headlines from the archive, written by the workflow) and `<week>.json` (the article the weekly routine writes) |
| `brief/` | `request.json` (the routine's request for fresh news), `articles.json` (the routine's input) and `summary.json` (the Thai + English brief the routine writes, shown above Top stories) |
| `build_static.py` | Builds the static GitHub Pages copy of the dashboard in `site/` |
| `.github/workflows/daily.yml` | GitHub Actions run: fetch, export brief input, build, publish. Starts when the routine pushes `brief/request.json` or `brief/summary.json`, and at midday |
| `templates/`, `static/` | Dashboard UI (HTML, CSS, vanilla JS) |

## Adding or changing sources

Edit `FEEDS` at the top of `news.py`. Any RSS or Atom URL works. Optional keys:

- `"category"` puts everything from that feed under one topic.
- `"limit"` caps how many items the feed keeps per refresh (default 40).
- `"match"` keeps only items whose headline or summary matches a pattern, such as `CHINA_RE` or `TECH_RE`.

Topic keywords are in `CATEGORIES` in the same file. The China names are in `CHINA_RE`.

A feed that fails is skipped and the rest still update. For example, VentureBeat sometimes rate-limits.


>## Disclaimer
>- **The news belongs to its publishers.** Headlines and short summaries come from the publishers' public RSS feeds, and every story links to the original article. This project is not affiliated with or endorsed by any of them. Read the full story on the publisher's site.
>- **The morning brief is written by AI.** Claude writes it automatically from the day's headlines, and nobody checks it before it is published. It can get facts wrong, miss context or mistranslate. Check the original article before you rely on it or share it.
>- **This is not professional advice.** Nothing on the dashboard is financial, investment, legal or medical advice.
>- **No guarantee.** Feeds can fail, stories can be missing or late, and the site can go down. The software is provided as is, under the license below.
>
>**ข้อจำกัดความรับผิดชอบ.** ข่าวทั้งหมดเป็นของสำนักข่าวต้นทาง แดชบอร์ดนี้แสดงเพียงพาดหัวและสรุปสั้นจาก RSS สาธารณะ พร้อมลิงก์ไปยังข่าวต้นฉบับ และไม่มีส่วนเกี่ยวข้องกับสำนักข่าวใด สรุปข่าวเช้าเขียนโดย AI (Claude) โดยอัตโนมัติและไม่มีคนตรวจก่อนเผยแพร่ จึงอาจมีข้อผิดพลาดหรือแปลคลาดเคลื่อน โปรดตรวจสอบกับข่าวต้นฉบับก่อนนำไปใช้หรือแชร์ เนื้อหาทั้งหมดไม่ใช่คำแนะนำด้านการเงิน การลงทุน กฎหมาย หรือการแพทย์

## License

The code is released under the [MIT License](LICENSE). The license covers this project's code only. News headlines, summaries and images remain the property of their publishers.
