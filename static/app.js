"use strict";

// ---------------------------------------------------------------- config
const CATEGORY_COLORS = {
  "Models & Research": "var(--c-models)",
  "Business": "var(--c-business)",
  "Policy & Society": "var(--c-policy)",
  "Products": "var(--c-products)",
  "Health & Science": "var(--c-health)",
  "Chips & Hardware": "var(--c-chips)",
  "Thailand": "var(--c-thailand)",
  "General": "var(--c-general)",
};
const PAGE_SIZE = 30;
// build_static.py adds this tag for the GitHub Pages copy, which reads JSON files instead of the Flask API.
const STATIC_META = document.querySelector('meta[name="static-build"]');
const IS_STATIC = !!STATIC_META;
const REPO = STATIC_META?.content || "";
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem("aidaily." + k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem("aidaily." + k, JSON.stringify(v)),
};

const state = {
  days: store.get("days", 1),
  category: "All",
  china: false,   // show only China stories; combines with the topic
  query: "",
  sort: "new",
  limit: PAGE_SIZE,
  data: null,
  saved: store.get("saved", {}),      // url -> {title, url, source, published}
  read: new Set(store.get("read", [])),
  weekly: null,   // published weeks, newest first
  week: null,     // week_start picked in the weekly section
};

const $ = (sel) => document.querySelector(sel);

// ---------------------------------------------------------------- helpers
const escapeHtml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => /^https?:\/\//i.test(u || "") ? escapeHtml(u) : "#";
const colorOf = (cat) => CATEGORY_COLORS[cat] || CATEGORY_COLORS.General;

function timeAgo(iso) {
  const mins = Math.round((Date.now() - new Date(iso)) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  return days === 1 ? "yesterday" : `${days}d ago`;
}

function dayLabel(iso) {
  const d = new Date(iso), today = new Date();
  const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(today) - start(d)) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
}

const fmtTime = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.hidden = true), 3200);
}

// ---------------------------------------------------------------- filtering
function filtered() {
  if (!state.data) return [];
  const q = state.query.trim().toLowerCase();
  let list = state.data.articles.filter((a) =>
    (!state.china || a.china) &&
    (state.category === "All" || a.category === state.category) &&
    (!q || `${a.title} ${a.summary} ${a.source}`.toLowerCase().includes(q)));
  if (state.sort === "coverage") {
    list = [...list].sort((a, b) => b.coverage - a.coverage || b.published.localeCompare(a.published));
  }
  return list;
}

function countBy(list, key) {
  const m = new Map();
  list.forEach((a) => m.set(a[key], (m.get(a[key]) || 0) + 1));
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

// ---------------------------------------------------------------- render: pieces
const thumbHtml = (a) => `
  <div class="thumb" style="--cat:${colorOf(a.category)}">
    <span aria-hidden="true">${escapeHtml((a.source || "?").trim().charAt(0).toUpperCase())}</span>
    ${a.image ? `<img src="${safeUrl(a.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}
  </div>`;

const coverageBadge = (a) => a.coverage >= 3
  ? `<span class="badge" title="Similar headlines from ${a.coverage} outlets"><svg class="icon"><use href="#i-flame"/></svg>${a.coverage} outlets</span>` : "";

const metaHtml = (a) => `
  <span class="meta">
    <span class="source">${escapeHtml(a.source)}</span><span aria-hidden="true">·</span>
    <time datetime="${escapeHtml(a.published)}" title="${escapeHtml(new Date(a.published).toLocaleString())}">${timeAgo(a.published)}</time>
    ${coverageBadge(a)}
  </span>`;

function cardHtml(a, i) {
  const saved = !!state.saved[a.url];
  return `
  <article class="card ${state.read.has(a.url) ? "is-read" : ""}" style="--cat:${colorOf(a.category)};animation-delay:${Math.min(i, 10) * 25}ms">
    <a href="${safeUrl(a.url)}" target="_blank" rel="noopener noreferrer" data-read="${escapeHtml(a.url)}" tabindex="-1" aria-hidden="true">${thumbHtml(a)}</a>
    <div class="card-body">
      <div class="card-top"><span class="tag">${escapeHtml(a.category)}</span></div>
      <h3><a href="${safeUrl(a.url)}" target="_blank" rel="noopener noreferrer" data-read="${escapeHtml(a.url)}">${escapeHtml(a.title)}</a></h3>
      ${a.summary ? `<p>${escapeHtml(a.summary)}</p>` : ""}
      <div class="card-foot">
        ${metaHtml(a)}
        <button class="save-btn" data-save="${escapeHtml(a.url)}" aria-pressed="${saved}" aria-label="${saved ? "Remove from saved" : "Save for later"}" title="${saved ? "Remove from saved" : "Save for later"}">
          <svg class="icon"><use href="#i-bookmark"/></svg>
        </button>
      </div>
    </div>
  </article>`;
}

function featureHtml(a) {
  return `
  <a class="feature" href="${safeUrl(a.url)}" target="_blank" rel="noopener noreferrer" data-read="${escapeHtml(a.url)}"
     style="--cat:${colorOf(a.category)};--feature-bg:linear-gradient(135deg, color-mix(in srgb, ${colorOf(a.category)} 70%, #0b0d1a), #0b0d1a)">
    ${a.image ? `<img src="${safeUrl(a.image)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}
    <span class="tag">${escapeHtml(a.category)}</span>
    <h3>${escapeHtml(a.title)}</h3>
    ${a.summary ? `<p>${escapeHtml(a.summary)}</p>` : ""}
    ${metaHtml(a)}
  </a>`;
}

// ---------------------------------------------------------------- render: sections
function renderHeader() {
  const now = new Date(), h = now.getHours();
  $("#greeting").textContent = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  $("#today-date").textContent = now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

function renderStatus() {
  const d = state.data;
  if (!d) return;
  const status = $("#status-text");
  if (d.refreshing) { status.textContent = "Fetching the latest stories…"; return; }
  const next = new Date(d.next_update);
  const nextDay = next.toDateString() === new Date().toDateString() ? "today" : "tomorrow";
  status.innerHTML = d.last_updated
    ? `<span class="dot" aria-hidden="true"></span> Updated ${escapeHtml(timeAgo(d.last_updated))} · next update ${nextDay} at ${escapeHtml(fmtTime(d.next_update))}`
    : "Not fetched yet — click refresh";
}

function renderStats() {
  const all = state.data.articles;
  const range = { 1: "in the last 24 hours", 3: "in the last 3 days", 7: "this week" }[state.days];
  $("#stat-stories").textContent = all.length;
  $("#stat-stories-sub").textContent = range;
  const outlets = countBy(all, "source");
  $("#stat-outlets").textContent = outlets.length;
  $("#stat-outlets-sub").textContent = outlets[0] ? `most from ${outlets[0][0]}` : " ";
  const topics = countBy(all.filter((a) => !["General", "Thailand"].includes(a.category)), "category");
  $("#stat-topic").textContent = topics[0] ? topics[0][0] : "—";
  $("#stat-topic").style.color = topics[0] ? colorOf(topics[0][0]) : "";
  $("#stat-topic-sub").textContent = topics[0] ? `${topics[0][1]} stories` : " ";
  $("#stat-saved").textContent = Object.keys(state.saved).length;
}

function renderBrief() {
  const brief = state.data.summary;
  $("#brief").hidden = !brief?.items?.length;
  if (!brief?.items?.length) return;
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Asia/Bangkok" }).format(new Date(brief.generated)));
  $("#brief-title").innerHTML = hour >= 15
    ? '<span lang="th">สรุปข่าวค่ำนี้</span> · Evening brief'
    : '<span lang="th">สรุปข่าวเช้านี้</span> · Morning brief';
  $("#brief-list").innerHTML = brief.items.map((it) => `
    <li>
      <div class="brief-th" lang="th">
        <a href="${safeUrl(it.url)}" target="_blank" rel="noopener noreferrer" data-read="${escapeHtml(it.url)}">${escapeHtml(it.title_th)}</a>
        <p>${escapeHtml(it.summary_th)}</p>
      </div>
      <div class="brief-en" lang="en">
        <strong>${escapeHtml(it.title_en)}</strong>
        <p>${escapeHtml(it.summary_en)}</p>
      </div>
      <span class="brief-source">${escapeHtml(it.source)}</span>
    </li>`).join("");
  $("#brief-meta").textContent = `${brief.model} · ${timeAgo(brief.generated)}`;
}

function renderFeatured() {
  const byId = new Map(state.data.articles.map((a) => [a.id, a]));
  const items = state.data.featured.map((id) => byId.get(id)).filter(Boolean);
  $("#featured").innerHTML = items.length
    ? items.map(featureHtml).join("")
    : `<div class="empty" style="grid-column:1/-1"><strong>No top stories yet</strong>Check back after the next update.</div>`;
}

function renderChina() {
  const byId = new Map(state.data.articles.map((a) => [a.id, a]));
  const items = (state.data.china_featured || []).map((id) => byId.get(id)).filter(Boolean);
  $("#china").hidden = $("#china-jump").hidden = !items.length;
  $("#china-grid").innerHTML = items.map(cardHtml).join("");
  $("#china-all").textContent = `See all ${plural(state.data.articles.filter((a) => a.china).length, "China headline")} ↓`;
}

function renderChips() {
  const china = state.data.articles.filter((a) => a.china);
  if (!china.length) state.china = false;
  const all = state.china ? china : state.data.articles;
  const counts = new Map(countBy(all, "category"));
  const cats = ["All", ...Object.keys(CATEGORY_COLORS).filter((c) => counts.has(c))];
  if (state.category !== "All" && !counts.has(state.category)) state.category = "All";
  $("#chips").innerHTML = cats.map((c) => `
    <button class="chip" data-cat="${escapeHtml(c)}" aria-pressed="${state.category === c}" style="--cat:${c === "All" ? "var(--accent)" : colorOf(c)}">
      ${c === "All" ? "" : '<span class="dot" aria-hidden="true"></span>'}${escapeHtml(c)}
      <span class="count">${c === "All" ? all.length : counts.get(c)}</span>
    </button>`).join("")
    + (china.length ? `
    <button class="chip chip-china" data-china="toggle" aria-pressed="${state.china}"><span><span lang="th">จีน</span> · China</span>
      <span class="count">${china.length}</span>
    </button>` : "");
}

function renderFeed() {
  const list = filtered();
  const feed = $("#feed");
  const af = $("#active-filter");
  if (state.query) {
    af.hidden = false;
    af.innerHTML = `${list.length} result${list.length === 1 ? "" : "s"} for “${escapeHtml(state.query)}”
      <button data-clear-search><svg class="icon"><use href="#i-x"/></svg>Clear</button>`;
  } else af.hidden = true;

  if (!list.length) {
    feed.innerHTML = `<div class="empty"><strong>Nothing matches</strong>Try another topic, a wider time range, or a different search.</div>`;
    $("#more-btn").hidden = true;
    return;
  }
  const shown = list.slice(0, state.limit);
  let html = "", lastDay = null;
  shown.forEach((a, i) => {
    if (state.sort === "new") {
      const label = dayLabel(a.published);
      if (label !== lastDay) { html += `<div class="day-label">${escapeHtml(label)}</div>`; lastDay = label; }
    }
    html += cardHtml(a, i);
  });
  feed.innerHTML = html;
  const more = $("#more-btn");
  more.hidden = list.length <= state.limit;
  more.textContent = `Show more stories (${list.length - state.limit} left)`;
}

function renderSidebar() {
  const all = state.data.articles;
  const trending = state.data.trending;
  $("#trending").innerHTML = trending.length
    ? trending.map(([w, c]) => `<button data-term="${escapeHtml(w)}">${escapeHtml(w)}<small>${c}</small></button>`).join("")
    : `<p class="panel-empty">Not enough headlines yet.</p>`;

  const bars = (rows, attr, colored) => {
    const max = rows[0]?.[1] || 1;
    return rows.map(([name, n]) => `
      <li><button ${attr}="${escapeHtml(name)}" style="--cat:${colored ? colorOf(name) : "var(--accent)"}">
        <div class="bar-row"><span>${escapeHtml(name)}</span><b>${n}</b></div>
        <div class="bar"><i style="width:${(n / max) * 100}%"></i></div>
      </button></li>`).join("");
  };
  $("#topic-bars").innerHTML = bars(countBy(all, "category"), "data-cat", true);
  $("#source-bars").innerHTML = bars(countBy(all, "source").slice(0, 7), "data-term", false);
  renderSaved();
}

function renderSaved() {
  const items = Object.values(state.saved).sort((a, b) => b.savedAt - a.savedAt);
  $("#saved-list").innerHTML = items.length
    ? items.slice(0, 8).map((a) => `
      <li>
        <a href="${safeUrl(a.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(a.title)}<small>${escapeHtml(a.source)} · ${timeAgo(a.published)}</small></a>
        <button data-save="${escapeHtml(a.url)}" aria-label="Remove from saved" title="Remove"><svg class="icon"><use href="#i-x"/></svg></button>
      </li>`).join("")
    : `<p class="panel-empty">Click the bookmark on any story to keep it here.</p>`;
  $("#stat-saved").textContent = items.length;
}

function renderAll() {
  renderStatus();
  renderStats();
  renderBrief();
  renderFeatured();
  renderChina();
  renderChips();
  renderFeed();
  renderSidebar();
}

// ---------------------------------------------------------------- weekly trends
const WEEKLY_SECTIONS = [
  ["interesting", "น่าสนใจ", "Interesting"],
  ["concerning", "น่ากังวล", "Concerning"],
  ["watch", "ควรระวัง", "Watch out"],
];
const dayDate = (d) => new Date(`${d}T12:00:00`);
const shortDay = (d) => dayDate(d).toLocaleDateString(undefined, { weekday: "short", day: "numeric" });
const longDay = (d) => dayDate(d).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
const weekRange = (w) => `${dayDate(w.week_start).toLocaleDateString(undefined, { day: "numeric", month: "short" })} – ${dayDate(w.week_end).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function numbersTable(head, rows) {
  return `<details class="viz-table"><summary>Show the numbers</summary><div class="table-wrap"><table>
    <thead><tr>${head.map((h) => `<th scope="col">${escapeHtml(h)}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((c, i) => i ? `<td>${c ?? "–"}</td>` : `<th scope="row">${escapeHtml(c)}</th>`).join("")}</tr>`).join("")}</tbody>
  </table></div></details>`;
}

// One small line per theme, all on the same scale so the panels compare honestly.
function themeTrendHtml(w) {
  const max = Math.max(1, ...w.themes.flatMap((t) => t.daily.filter((n) => n !== null)));
  const W = 168, H = 56, padX = 6, padTop = 6, padBottom = 4;
  const x = (i) => padX + (i * (W - padX * 2)) / 6;
  const y = (n) => padTop + (1 - n / max) * (H - padTop - padBottom);
  const panels = w.themes.map((t) => {
    let path = "", pen = false;
    t.daily.forEach((n, i) => {
      if (n === null) { pen = false; return; }
      path += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(n).toFixed(1)}`;
      pen = true;
    });
    const dots = t.daily.map((n, i) => n === null ? "" : `
      <circle class="spark-dot" cx="${x(i)}" cy="${y(n)}" r="3"></circle>
      <rect class="hit" x="${x(i) - 12}" y="0" width="24" height="${H}" data-tip="${escapeHtml(`${t.name_en}, ${longDay(w.days[i])}: ${plural(n, "headline")}`)}"></rect>`).join("");
    return `
      <div class="spark">
        <div class="spark-head"><span><span lang="th">${escapeHtml(t.name_th)}</span><small>${escapeHtml(t.name_en)}</small></span><b>${t.total}</b></div>
        <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(`${t.name_en}: ${t.daily.map((n) => n ?? "no data").join(", ")} headlines per day`)}">
          <line class="baseline" x1="${padX}" x2="${W - padX}" y1="${H - padBottom}" y2="${H - padBottom}"></line>
          <path class="spark-line" d="${path}"></path>${dots}
        </svg>
        <div class="spark-axis"><span>${escapeHtml(shortDay(w.days[0]))}</span><span>${escapeHtml(shortDay(w.days[6]))}</span></div>
      </div>`;
  }).join("");
  return `
    <figure class="viz">
      <figcaption><strong>Themes day by day</strong><span>Headlines per day whose title contains the theme's keywords. Same scale in every panel, top = ${max}.</span></figcaption>
      <div class="sparks">${panels}</div>
      ${numbersTable(["Theme", ...w.days.map(shortDay), "Total"], w.themes.map((t) => [t.name_en, ...t.daily, t.total]))}
    </figure>`;
}

function weekChangeHtml(w) {
  const max = Math.max(0.1, ...w.themes.flatMap((t) => [t.avg || 0, t.prev_avg || 0]));
  const partial = w.prev_saved_days < 7
    ? ` The archive has only ${w.prev_saved_days} of last week's 7 days.` : "";
  const rows = w.themes.map((t) => `
    <li>
      <div class="pair-label"><span lang="th">${escapeHtml(t.name_th)}</span><small>${escapeHtml(t.name_en)}</small></div>
      <div class="pair-bars">
        <div class="pair-row" data-tip="${escapeHtml(`${t.name_en}, last week: ${t.prev_avg ?? "no data"} a day`)}"><i class="prev" style="width:${((t.prev_avg || 0) / max) * 100}%"></i><span>${t.prev_avg ?? "–"}</span></div>
        <div class="pair-row" data-tip="${escapeHtml(`${t.name_en}, this week: ${t.avg} a day`)}"><i class="now" style="width:${((t.avg || 0) / max) * 100}%"></i><span>${t.avg ?? "–"}</span></div>
      </div>
    </li>`).join("");
  return `
    <figure class="viz">
      <figcaption><strong>This week vs last week</strong><span>Average matching headlines per saved day.${escapeHtml(partial)}</span></figcaption>
      <div class="legend"><span><i class="prev"></i>Last week</span><span><i class="now"></i>This week</span></div>
      <ul class="pairs">${rows}</ul>
      ${numbersTable(["Theme", "Last week / day", "This week / day"], w.themes.map((t) => [t.name_en, t.prev_avg, t.avg]))}
    </figure>`;
}

function topicsByDayHtml(w) {
  const totals = w.days.map((_, i) => w.topics.reduce((s, t) => s + (t.daily[i] || 0), 0));
  const max = Math.max(1, ...totals);
  const W = 420, H = 200, left = 30, bottom = 22, top = 8, slot = (W - left) / 7, barW = Math.min(34, slot * 0.62);
  const y = (n) => top + (1 - n / max) * (H - top - bottom);
  const ticks = [0, Math.round(max / 2), max];
  let bars = "";
  w.days.forEach((d, i) => {
    const bx = left + slot * i + (slot - barW) / 2;
    if (w.topics.every((t) => t.daily[i] === null)) {
      bars += `<text class="axis-label" x="${bx + barW / 2}" y="${H - bottom - 6}" text-anchor="middle">not saved</text>`;
    }
    let acc = 0;
    w.topics.forEach((t) => {
      const n = t.daily[i] || 0;
      if (!n) return;
      const y1 = y(acc + n), h = y(acc) - y1;
      bars += `<rect class="seg" x="${bx}" y="${y1}" width="${barW}" height="${h}" style="fill:${colorOf(t.category)}"
        data-tip="${escapeHtml(`${longDay(d)}, ${t.category}: ${plural(n, "headline")}`)}"></rect>`;
      acc += n;
    });
    bars += `<text class="axis-label" x="${bx + barW / 2}" y="${H - 6}" text-anchor="middle">${escapeHtml(shortDay(d))}</text>`;
  });
  const grid = ticks.map((t) => `<line class="grid" x1="${left}" x2="${W}" y1="${y(t)}" y2="${y(t)}"></line>
    <text class="axis-label" x="${left - 6}" y="${y(t) + 4}" text-anchor="end">${t}</text>`).join("");
  return `
    <figure class="viz">
      <figcaption><strong>Topics by day</strong><span>Every headline saved that day, by dashboard topic.</span></figcaption>
      <div class="legend">${w.topics.map((t) => `<span><i style="background:${colorOf(t.category)}"></i>${escapeHtml(t.category)}</span>`).join("")}</div>
      <svg class="stack" viewBox="0 0 ${W} ${H}" role="img" aria-label="Headlines per day by topic; the table below has the numbers">${grid}${bars}</svg>
      ${numbersTable(["Topic", ...w.days.map(shortDay)], w.topics.map((t) => [t.category, ...t.daily]))}
    </figure>`;
}

// The routine separates paragraphs with a blank line.
function paragraphs(text) {
  return text.split(/\n\s*\n/).map((p) => `<p>${escapeHtml(p.trim())}</p>`).join("");
}

function weeklyItemHtml(it, themes) {
  const theme = themes.find((t) => t.id === it.theme);
  return `
    <li>
      <div class="brief-th" lang="th"><h4>${escapeHtml(it.title_th)}</h4>${paragraphs(it.body_th)}</div>
      <div class="brief-en" lang="en"><strong>${escapeHtml(it.title_en)}</strong>${paragraphs(it.body_en)}</div>
      <div class="weekly-sources">
        ${theme ? `<span class="brief-source">${escapeHtml(theme.name_en)}</span>` : ""}
        <ul class="weekly-links">${it.links.map((l) => `
          <li><a href="${safeUrl(l.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.title)}</a> <small>${escapeHtml(l.source)}</small></li>`).join("")}
        </ul>
      </div>
    </li>`;
}

function renderWeekly() {
  const weeks = state.weekly;
  const has = Array.isArray(weeks) && weeks.length > 0;
  $("#weekly").hidden = $("#weekly-jump").hidden = !has;
  if (!has) return;
  const w = weeks.find((x) => x.week_start === state.week) || weeks[0];
  $("#weekly-week").innerHTML = weeks.map((x) =>
    `<option value="${escapeHtml(x.week_start)}" ${x === w ? "selected" : ""}>${escapeHtml(weekRange(x))}</option>`).join("");
  $("#weekly-body").innerHTML = `
    <div class="weekly-intro">
      <p class="weekly-range">${escapeHtml(weekRange(w))} · ${plural(w.headline_count, "headline")} from ${plural(w.saved_days.length, "saved day")}</p>
      <h3 lang="th">${escapeHtml(w.title_th)}</h3>
      <p class="weekly-en-title" lang="en">${escapeHtml(w.title_en)}</p>
      <div class="weekly-intro-th" lang="th">${paragraphs(w.intro_th)}</div>
      <div class="weekly-en" lang="en">${paragraphs(w.intro_en)}</div>
    </div>
    <div class="viz-grid">${themeTrendHtml(w)}${weekChangeHtml(w)}${topicsByDayHtml(w)}</div>
    <div class="weekly-sections">${WEEKLY_SECTIONS.map(([key, th, en]) => w.sections[key]?.length ? `
      <section class="brief weekly-section is-${key}">
        <div class="brief-head"><h3><span lang="th">${th}</span> · ${en}</h3></div>
        <ol class="brief-list">${w.sections[key].map((it) => weeklyItemHtml(it, w.themes)).join("")}</ol>
      </section>` : "").join("")}
    </div>
    <p class="brief-meta">Written by ${escapeHtml(w.model)} · ${escapeHtml(timeAgo(w.generated))}. The numbers are counted by the site from the
      <a href="https://korawitjung.github.io/ai-news-archive-site/" target="_blank" rel="noopener">news archive</a>, not by the AI.</p>`;
}

async function loadWeekly() {
  try {
    const res = await fetch(IS_STATIC ? "data/weekly.json" : "api/weekly", { cache: "no-cache" });
    if (!res.ok) throw new Error(res.status);
    state.weekly = await res.json();
  } catch {
    state.weekly = null;
  }
  renderWeekly();
}

function showTip(e) {
  const tip = $("#viz-tip");
  const t = e.target.closest?.("[data-tip]");
  if (!t) { tip.hidden = true; return; }
  tip.textContent = t.dataset.tip;
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  tip.style.left = `${Math.min(window.innerWidth - r.width - 8, Math.max(8, e.clientX - r.width / 2))}px`;
  tip.style.top = `${Math.max(8, e.clientY - r.height - 14)}px`;
}

function renderLoading() {
  $("#featured").innerHTML = `<div class="skeleton" style="grid-row:span 2"></div><div class="skeleton"></div><div class="skeleton"></div>`;
  $("#feed").innerHTML = Array.from({ length: 5 }, () => `<div class="skeleton skeleton-card"></div>`).join("");
}

// ---------------------------------------------------------------- data
async function load({ quiet = false } = {}) {
  if (!quiet && !state.data) renderLoading();
  try {
    const url = IS_STATIC ? `data/news-${state.days}.json` : `api/news?days=${state.days}`;
    const res = await fetch(url, { cache: "no-cache" });
    if (!res.ok) throw new Error(res.status);
    state.data = await res.json();
    renderAll();
    if (!IS_STATIC && state.data.refreshing) setTimeout(() => load({ quiet: true }), 4000);
  } catch (err) {
    if (IS_STATIC) {
      $("#status-text").textContent = "Couldn't load the news data file.";
      if (!state.data) $("#feed").innerHTML = `<div class="empty"><strong>Can't load news</strong>The data file couldn't be loaded. Try reloading in a few minutes.</div>`;
    } else {
      $("#status-text").textContent = "Couldn't reach the news server. Is app.py running?";
      if (!state.data) $("#feed").innerHTML = `<div class="empty"><strong>Can't load news</strong>Start the server with <code>python app.py</code> and reload.</div>`;
    }
  }
}

async function refreshNow() {
  const btn = $("#refresh-btn");
  if (btn.classList.contains("spinning")) return;
  btn.classList.add("spinning");
  $("#status-text").textContent = "Fetching the latest stories…";
  try {
    const res = await fetch("api/refresh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    const r = await res.json();
    if (r.status === "busy") toast("Already updating — hang on a moment");
    else {
      const failed = Object.keys(r.errors || {});
      toast(`${r.new} new ${r.new === 1 ? "story" : "stories"}` + (failed.length ? ` · ${failed.length} source${failed.length > 1 ? "s" : ""} unavailable` : ""));
    }
    await load({ quiet: true });
  } catch {
    toast("Refresh failed — check your connection");
  } finally {
    btn.classList.remove("spinning");
  }
}

// ---------------------------------------------------------------- actions
function toggleSave(url) {
  if (state.saved[url]) delete state.saved[url];
  else {
    const a = state.data?.articles.find((x) => x.url === url);
    if (!a) return;
    state.saved[url] = { url: a.url, title: a.title, source: a.source, published: a.published, savedAt: Date.now() };
    toast("Saved for later");
  }
  store.set("saved", state.saved);
  document.querySelectorAll(`.save-btn[data-save="${CSS.escape(url)}"]`).forEach((b) => {
    const on = !!state.saved[url];
    b.setAttribute("aria-pressed", on);
    b.setAttribute("aria-label", on ? "Remove from saved" : "Save for later");
    b.title = on ? "Remove from saved" : "Save for later";
  });
  renderSaved();
}

function markRead(url) {
  if (state.read.has(url)) return;
  state.read.add(url);
  store.set("read", [...state.read].slice(-1500));
  document.querySelectorAll(`[data-read="${CSS.escape(url)}"]`).forEach((el) => el.closest(".card")?.classList.add("is-read"));
}

function setSearch(term) {
  state.query = term;
  state.limit = PAGE_SIZE;
  $("#search").value = term;
  renderFeed();
  $("#feed-title").scrollIntoView({ behavior: "smooth", block: "start" });
}

function setChina(on) {
  state.china = on;
  state.limit = PAGE_SIZE;
  renderChips();
  renderFeed();
}

function setCategory(cat) {
  state.category = cat;
  state.limit = PAGE_SIZE;
  renderChips();
  renderFeed();
}

// ---------------------------------------------------------------- events
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-save],[data-cat],[data-china],[data-term],[data-days],[data-clear-search],[data-read]");
  if (!t) return;
  if (t.dataset.save !== undefined) { e.preventDefault(); toggleSave(t.dataset.save); }
  else if (t.dataset.cat !== undefined) {
    setCategory(t.dataset.cat === state.category && t.closest(".bars") ? "All" : t.dataset.cat);
    if (t.closest(".sidebar")) $("#feed-title").scrollIntoView({ behavior: "smooth" });
  }
  else if (t.dataset.china === "toggle") setChina(!state.china);
  else if (t.dataset.china === "show") {
    state.category = "All";
    setChina(true);
    $("#feed-title").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  else if (t.dataset.term !== undefined) setSearch(t.dataset.term);
  else if (t.dataset.clearSearch !== undefined) setSearch("");
  else if (t.dataset.days !== undefined) {
    state.days = Number(t.dataset.days);
    store.set("days", state.days);
    state.limit = PAGE_SIZE;
    document.querySelectorAll(".segmented button").forEach((b) => b.setAttribute("aria-pressed", b === t));
    load({ quiet: true });
  }
  else if (t.dataset.read !== undefined) markRead(t.dataset.read);
});
// Middle-click opens in a new tab too; count it as read.
document.addEventListener("auxclick", (e) => {
  const t = e.target.closest("[data-read]");
  if (t) markRead(t.dataset.read);
});

let searchTimer;
$("#search").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { state.query = e.target.value; state.limit = PAGE_SIZE; renderFeed(); }, 120);
});
$("#search").addEventListener("keydown", (e) => { if (e.key === "Escape") { setSearch(""); e.target.blur(); } });
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) {
    e.preventDefault();
    $("#search").focus();
  }
});
$("#sort").addEventListener("change", (e) => { state.sort = e.target.value; renderFeed(); });
$("#weekly-week").addEventListener("change", (e) => { state.week = e.target.value; renderWeekly(); });
document.addEventListener("pointermove", showTip);
document.addEventListener("scroll", () => ($("#viz-tip").hidden = true), { passive: true });
$("#more-btn").addEventListener("click", () => { state.limit += PAGE_SIZE; renderFeed(); });
const refreshBtn = $("#refresh-btn");
if (!IS_STATIC) refreshBtn.addEventListener("click", refreshNow);
else if (REPO) {
  refreshBtn.title = "Run the update on GitHub";
  refreshBtn.setAttribute("aria-label", "Run the update on GitHub");
  refreshBtn.addEventListener("click", () =>
    window.open(`https://github.com/${REPO}/actions/workflows/daily.yml`, "_blank", "noopener"));
}
else refreshBtn.hidden = true;
$("#theme-btn").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("aidaily.theme", next);
});

// When the tab has been open overnight, pick up the morning update automatically.
document.addEventListener("visibilitychange", () => { if (!document.hidden) { renderHeader(); load({ quiet: true }); } });
setInterval(() => { renderHeader(); load({ quiet: true }); }, 15 * 60 * 1000);

// ---------------------------------------------------------------- start
document.querySelectorAll(".segmented button").forEach((b) => b.setAttribute("aria-pressed", Number(b.dataset.days) === state.days));
renderHeader();
load();
loadWeekly();
