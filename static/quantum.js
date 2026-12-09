"use strict";

// The quantum page: its news, the weekly analysis the Sunday routine writes, and the learning path.
const TOPIC_COLORS = {
  "Hardware": "var(--c-chips)",
  "Research": "var(--c-models)",
  "Business": "var(--c-business)",
  "Security & PQC": "var(--c-policy)",
  "Policy": "var(--c-products)",
  "Applications": "var(--c-health)",
  "Thailand": "var(--c-thailand)",
  "General": "var(--c-general)",
};
const SECTIONS = [
  ["progress", "ความคืบหน้าทางเทคโนโลยี", "Technology progress"],
  ["business", "ธุรกิจและการลงทุน", "Business & investment"],
  ["watch", "ความเสี่ยงและสิ่งที่ต้องจับตา", "Risks to watch"],
];
const PAGE_SIZE = 30;
const IS_STATIC = !!document.querySelector('meta[name="static-build"]');
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem("aidaily." + k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem("aidaily." + k, JSON.stringify(v)),
};
const state = { data: null, path: null, topic: "All", query: "", sort: "new", limit: PAGE_SIZE, week: null,
                done: new Set(store.get("quantum.done", [])) };

const $ = (sel) => document.querySelector(sel);
const escapeHtml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => /^https?:\/\//i.test(u || "") ? escapeHtml(u) : "#";
const colorOf = (t) => TOPIC_COLORS[t] || TOPIC_COLORS.General;
const paragraphs = (text) => String(text || "").split(/\n\s*\n/).map((p) => `<p>${escapeHtml(p.trim())}</p>`).join("");
const dayDate = (d) => new Date(`${d}T12:00:00`);
const weekRange = (w) => `${dayDate(w.week_start).toLocaleDateString(undefined, { day: "numeric", month: "short" })} – ${dayDate(w.week_end).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`;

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

function countBy(list, key) {
  const m = new Map();
  list.forEach((a) => m.set(a[key], (m.get(a[key]) || 0) + 1));
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

const stageTitle = (id) => state.path?.stages.find((s) => s.id === id)?.title_th || id;

// ---------------------------------------------------------------- header and stats
function renderHeader() {
  $("#today-date").textContent = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

function renderStats() {
  const d = state.data;
  $("#status-text").innerHTML = d.last_updated
    ? `<span class="dot" aria-hidden="true"></span> Updated ${escapeHtml(timeAgo(d.last_updated))} · refreshes with the AI news`
    : "Not fetched yet";
  const all = d.articles;
  $("#stat-stories").textContent = all.length;
  $("#stat-stories-sub").textContent = `in the last ${d.days} days`;
  const outlets = countBy(all, "source");
  $("#stat-outlets").textContent = outlets.length;
  $("#stat-outlets-sub").textContent = outlets[0] ? `most from ${outlets[0][0]}` : " ";
  const topics = countBy(all.filter((a) => !["General", "Thailand"].includes(a.category)), "category");
  $("#stat-topic").textContent = topics[0] ? topics[0][0] : "—";
  $("#stat-topic").style.color = topics[0] ? colorOf(topics[0][0]) : "";
  $("#stat-topic-sub").textContent = topics[0] ? `${topics[0][1]} stories` : " ";
}

function renderLearnStat() {
  const total = state.path?.stages.length || 0;
  const done = state.path ? state.path.stages.filter((s) => state.done.has(s.id)).length : 0;
  $("#stat-learn").textContent = `${done}/${total}`;
}

// ---------------------------------------------------------------- weekly analysis
function linksHtml(links) {
  return `<ul class="weekly-links">${links.map((l) => `
    <li><a href="${safeUrl(l.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.title)}</a> <small>${escapeHtml(l.source)}</small></li>`).join("")}
  </ul>`;
}

const itemHtml = (it, extra = "") => `
  <li>
    <div class="brief-th" lang="th"><h4>${escapeHtml(it.title_th)}</h4>${paragraphs(it.body_th)}</div>
    <div class="brief-en" lang="en"><strong>${escapeHtml(it.title_en)}</strong>${paragraphs(it.body_en)}</div>
    <div class="weekly-sources">${extra}${linksHtml(it.links)}</div>
  </li>`;

function topicTableHtml(w) {
  const max = Math.max(1, ...w.topics.map((t) => Math.max(t.count, t.prev)));
  return `
    <div class="panel q-topics">
      <h3><span lang="th">จำนวนข่าวตามหัวข้อ</span> · Headlines by topic <small>this week vs last week</small></h3>
      <ul class="bars">${w.topics.map((t) => `
        <li style="--cat:${colorOf(t.category)}">
          <div class="bar-row"><span>${escapeHtml(t.category)}</span><b>${t.count} <small>(${t.prev})</small></b></div>
          <div class="bar"><i style="width:${(t.count / max) * 100}%"></i></div>
        </li>`).join("")}
      </ul>
    </div>`;
}

function renderAnalysis() {
  const weeks = state.data.analyses || [];
  $("#analysis-pick").hidden = weeks.length < 2;
  if (!weeks.length) {
    $("#analysis-body").innerHTML = `
      <div class="brief q-empty" lang="th">
        <p><strong>บทวิเคราะห์ฉบับแรกจะออกวันอาทิตย์ หลังบทความแนวโน้ม AI ประจำสัปดาห์</strong></p>
        <p>Claude จะอ่านข่าวควอนตัมทั้งสัปดาห์ แล้วเขียนสรุปความคืบหน้า ธุรกิจ ความเสี่ยง และสิ่งที่ควรเรียนจากข่าวสัปดาห์นั้น ระหว่างนี้อ่านข่าวล่าสุดและเริ่มแนวทางเรียนรู้ด้านล่างได้เลย</p>
      </div>`;
    return;
  }
  const w = weeks.find((x) => x.week_start === state.week) || weeks[0];
  $("#analysis-week").innerHTML = weeks.map((x) =>
    `<option value="${escapeHtml(x.week_start)}" ${x === w ? "selected" : ""}>${escapeHtml(weekRange(x))}</option>`).join("");
  $("#analysis-body").innerHTML = `
    <div class="weekly-intro">
      <p class="weekly-range">${escapeHtml(weekRange(w))} · ${w.headline_count} headlines (last week ${w.prev_count})</p>
      <h3 lang="th">${escapeHtml(w.title_th)}</h3>
      <p class="weekly-en-title" lang="en">${escapeHtml(w.title_en)}</p>
      <div class="weekly-intro-th" lang="th">${paragraphs(w.intro_th)}</div>
      <div class="weekly-en" lang="en">${paragraphs(w.intro_en)}</div>
    </div>
    ${w.topics.length ? topicTableHtml(w) : ""}
    <div class="weekly-sections">
      ${SECTIONS.map(([key, th, en]) => w.sections[key]?.length ? `
        <section class="brief weekly-section is-${key}">
          <div class="brief-head"><h3><span lang="th">${th}</span> · ${en}</h3></div>
          <ol class="brief-list">${w.sections[key].map((it) => itemHtml(it)).join("")}</ol>
        </section>` : "").join("")}
      ${w.learn.length ? `
        <section class="brief weekly-section is-learn">
          <div class="brief-head"><h3><span lang="th">เรียนอะไรจากข่าวสัปดาห์นี้</span> · Learn from this week</h3></div>
          <ol class="brief-list">${w.learn.map((it) => itemHtml(it,
            `<a class="brief-source q-stage-link" href="#stage-${escapeHtml(it.stage)}" lang="th">ทบทวน: ${escapeHtml(stageTitle(it.stage))} ↓</a>`)).join("")}</ol>
        </section>` : ""}
    </div>
    <p class="brief-meta">Written by ${escapeHtml(w.model)} · ${escapeHtml(timeAgo(w.generated))}. The topic counts are made by the site, not by the AI. Not investment advice.</p>`;
}

// ---------------------------------------------------------------- news
function filtered() {
  const q = state.query.trim().toLowerCase();
  let list = state.data.articles.filter((a) =>
    (state.topic === "All" || a.category === state.topic) &&
    (!q || `${a.title} ${a.summary} ${a.source}`.toLowerCase().includes(q)));
  if (state.sort === "coverage") list = [...list].sort((a, b) => b.coverage - a.coverage || b.published.localeCompare(a.published));
  return list;
}

function cardHtml(a, i) {
  const initial = escapeHtml((a.source || "?").trim().charAt(0).toUpperCase());
  return `
  <article class="card" style="--cat:${colorOf(a.category)};animation-delay:${Math.min(i, 10) * 25}ms">
    <a href="${safeUrl(a.url)}" target="_blank" rel="noopener noreferrer" tabindex="-1" aria-hidden="true">
      <div class="thumb" style="--cat:${colorOf(a.category)}"><span aria-hidden="true">${initial}</span>
        ${a.image ? `<img src="${safeUrl(a.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}</div>
    </a>
    <div class="card-body">
      <div class="card-top"><span class="tag">${escapeHtml(a.category)}</span></div>
      <h3><a href="${safeUrl(a.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(a.title)}</a></h3>
      ${a.summary ? `<p>${escapeHtml(a.summary)}</p>` : ""}
      <div class="card-foot"><span class="meta">
        <span class="source">${escapeHtml(a.source)}</span><span aria-hidden="true">·</span>
        <time datetime="${escapeHtml(a.published)}" title="${escapeHtml(new Date(a.published).toLocaleString())}">${timeAgo(a.published)}</time>
        ${a.coverage >= 3 ? `<span class="badge" title="Similar headlines from ${a.coverage} outlets"><svg class="icon"><use href="#i-flame"/></svg>${a.coverage} outlets</span>` : ""}
      </span></div>
    </div>
  </article>`;
}

function renderChips() {
  const all = state.data.articles;
  const counts = new Map(countBy(all, "category"));
  const topics = ["All", ...Object.keys(TOPIC_COLORS).filter((t) => counts.has(t))];
  if (state.topic !== "All" && !counts.has(state.topic)) state.topic = "All";
  $("#chips").innerHTML = topics.map((t) => `
    <button class="chip" data-topic="${escapeHtml(t)}" aria-pressed="${state.topic === t}" style="--cat:${t === "All" ? "var(--accent)" : colorOf(t)}">
      ${t === "All" ? "" : '<span class="dot" aria-hidden="true"></span>'}${escapeHtml(t)}
      <span class="count">${t === "All" ? all.length : counts.get(t)}</span>
    </button>`).join("");
}

function renderFeed() {
  const list = filtered();
  const af = $("#active-filter");
  af.hidden = !state.query;
  if (state.query) af.innerHTML = `${list.length} result${list.length === 1 ? "" : "s"} for “${escapeHtml(state.query)}”
    <button data-clear-search><svg class="icon"><use href="#i-x"/></svg>Clear</button>`;
  if (!list.length) {
    $("#feed").innerHTML = `<div class="empty"><strong>Nothing matches</strong>Try another topic or search.</div>`;
    $("#more-btn").hidden = true;
    return;
  }
  let html = "", lastDay = null;
  list.slice(0, state.limit).forEach((a, i) => {
    if (state.sort === "new") {
      const label = dayLabel(a.published);
      if (label !== lastDay) { html += `<div class="day-label">${escapeHtml(label)}</div>`; lastDay = label; }
    }
    html += cardHtml(a, i);
  });
  $("#feed").innerHTML = html;
  $("#more-btn").hidden = list.length <= state.limit;
  $("#more-btn").textContent = `Show more stories (${list.length - state.limit} left)`;
}

function renderSidebar() {
  const all = state.data.articles;
  $("#trending").innerHTML = state.data.trending.length
    ? state.data.trending.map(([w, c]) => `<button data-term="${escapeHtml(w)}">${escapeHtml(w)}<small>${c}</small></button>`).join("")
    : `<p class="panel-empty">Not enough headlines yet.</p>`;
  const bars = (rows, attr, colored) => {
    const max = rows[0]?.[1] || 1;
    return rows.map(([name, n]) => `
      <li><button ${attr}="${escapeHtml(name)}" style="--cat:${colored ? colorOf(name) : "var(--accent)"}">
        <div class="bar-row"><span>${escapeHtml(name)}</span><b>${n}</b></div>
        <div class="bar"><i style="width:${(n / max) * 100}%"></i></div>
      </button></li>`).join("");
  };
  $("#topic-bars").innerHTML = bars(countBy(all, "category"), "data-topic", true);
  $("#source-bars").innerHTML = bars(countBy(all, "source").slice(0, 7), "data-term", false);
}

// ---------------------------------------------------------------- learning path
function renderPath() {
  const p = state.path;
  if (!p) {
    $("#learn-body").innerHTML = `<div class="empty"><strong>The learning path could not be loaded</strong>Reload the page to try again.</div>`;
    return;
  }
  $("#learn-body").innerHTML = `
    <div class="q-learn-intro">
      <div lang="th">${paragraphs(p.intro_th)}</div>
      <div class="brief-en" lang="en">${paragraphs(p.intro_en)}</div>
    </div>
    <ol class="q-stages">${p.stages.map((s, i) => {
      const done = state.done.has(s.id);
      return `
      <li class="q-stage ${done ? "is-done" : ""}" id="stage-${escapeHtml(s.id)}">
        <div class="q-stage-head">
          <span class="q-stage-num" aria-hidden="true">${i + 1}</span>
          <div>
            <h3 lang="th">${escapeHtml(s.title_th)}</h3>
            <p class="q-stage-en" lang="en">${escapeHtml(s.title_en)} · <span lang="th">${escapeHtml(s.time_th)}</span></p>
          </div>
          <label class="q-done"><input type="checkbox" data-stage="${escapeHtml(s.id)}" ${done ? "checked" : ""}> <span lang="th">เรียนแล้ว</span></label>
        </div>
        <div lang="th">${paragraphs(s.summary_th)}</div>
        <details class="q-en"><summary>English</summary>${paragraphs(s.summary_en)}</details>
        <div class="q-stage-grid">
          <div>
            <h4 lang="th">คำที่ต้องรู้</h4>
            <dl class="q-terms">${s.concepts.map((c) => `<dt>${escapeHtml(c.term)}</dt><dd lang="th">${escapeHtml(c.th)}</dd>`).join("")}</dl>
          </div>
          <div>
            <h4 lang="th">ทำไมธุรกิจต้องสนใจ</h4>
            <p lang="th">${escapeHtml(s.business_th)}</p>
            <h4 lang="th">ทดสอบตัวเอง</h4>
            <p lang="th" class="q-check">${escapeHtml(s.checkpoint_th)}</p>
          </div>
        </div>
        <h4 lang="th">เรียนต่อ</h4>
        <ul class="q-resources">${s.resources.map((r) => `
          <li><a href="${safeUrl(r.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.title)}</a>
            <span class="q-kind" lang="th">${escapeHtml(r.kind)}</span> <small lang="th">${escapeHtml(r.note_th)}</small></li>`).join("")}
        </ul>
      </li>`;
    }).join("")}</ol>
    <section class="brief q-checklist">
      <div class="brief-head"><h3><span lang="th">เช็กลิสต์อ่านข่าวควอนตัม</span> · Checklist for quantum news</h3></div>
      <ol class="brief-list">${p.checklist_th.map((c, i) => `
        <li><div class="brief-th" lang="th"><p>${escapeHtml(c)}</p></div><div class="brief-en" lang="en"><p>${escapeHtml(p.checklist_en[i] || "")}</p></div></li>`).join("")}
      </ol>
    </section>`;
  renderLearnStat();
}

// ---------------------------------------------------------------- load and events
async function getJson(url) {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

async function load() {
  const [data, path] = await Promise.allSettled([
    getJson(IS_STATIC ? "data/quantum.json" : "api/quantum"), getJson("static/quantum-path.json")]);
  state.path = path.status === "fulfilled" ? path.value : null;
  renderPath();
  if (data.status !== "fulfilled") {
    $("#status-text").textContent = "Couldn't load the quantum news.";
    $("#feed").innerHTML = `<div class="empty"><strong>Couldn't load the news</strong>Reload the page to try again.</div>`;
    $("#analysis-body").innerHTML = "";
    return;
  }
  state.data = data.value;
  renderStats();
  renderAnalysis();
  renderChips();
  renderFeed();
  renderSidebar();
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

function setTopic(topic) {
  state.topic = topic;
  state.limit = PAGE_SIZE;
  renderChips();
  renderFeed();
  $("#news").scrollIntoView({ behavior: "smooth", block: "start" });
}

function setSearch(term) {
  state.query = term;
  state.limit = PAGE_SIZE;
  $("#search").value = term;
  renderFeed();
}

document.addEventListener("click", (e) => {
  const topic = e.target.closest("[data-topic]");
  if (topic && state.data) return setTopic(topic.dataset.topic);
  const term = e.target.closest("[data-term]");
  if (term && state.data) { setSearch(term.dataset.term); $("#news").scrollIntoView({ behavior: "smooth" }); return; }
  if (e.target.closest("[data-clear-search]")) setSearch("");
});
document.addEventListener("change", (e) => {
  const box = e.target.closest("input[data-stage]");
  if (!box) return;
  box.checked ? state.done.add(box.dataset.stage) : state.done.delete(box.dataset.stage);
  store.set("quantum.done", [...state.done]);
  box.closest(".q-stage").classList.toggle("is-done", box.checked);
  renderLearnStat();
});
let searchTimer;
$("#search").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => state.data && setSearch(e.target.value), 150);
});
$("#search").addEventListener("keydown", (e) => { if (e.key === "Escape") { setSearch(""); e.target.blur(); } });
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !/input|select|textarea/i.test(document.activeElement.tagName)) { e.preventDefault(); $("#search").focus(); }
});
$("#sort").addEventListener("change", (e) => { state.sort = e.target.value; renderFeed(); });
$("#analysis-week").addEventListener("change", (e) => { state.week = e.target.value; renderAnalysis(); });
$("#more-btn").addEventListener("click", () => { state.limit += PAGE_SIZE; renderFeed(); });
$("#theme-btn").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("aidaily.theme", next);
});

renderHeader();
load();
