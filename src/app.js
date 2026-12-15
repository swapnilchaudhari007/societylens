import { runSwarm, complianceScore, overchargeEstimate, tagValue } from "./engine/swarm.js";
import { detectDocType, segment } from "./engine/segment.js";
import { auditMarkdown, gbmResolution } from "./engine/report.js";
import { summarize } from "./engine/schema.js";
import { RULEBOOK_VERSION } from "./engine/rulebook.js";
import { askModel } from "./llm.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const inr = (n) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SAMPLE_FILES = ["bye-laws-excerpt.txt", "agm-minutes-2026.txt", "maintenance-bill-nov-2026.txt"];
const STORE_KEY = "societylens:v1";

const state = {
  docs: [], // {name, text, docType}
  bb: null,
  llm: { provider: "none", base: "", model: "", key: "" },
  running: false,
};

/* ───────────── persistence (best effort) ───────────── */
function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ docs: state.docs, bb: state.bb, society: $("#societyName").value }));
  } catch { /* storage may be unavailable */ }
}
function restore() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    state.docs = data.docs || [];
    $("#societyName").value = data.society || "";
    if (data.bb) {
      state.bb = data.bb;
      document.body.classList.add("audited");
    }
  } catch { /* ignore */ }
}

/* ───────────── documents ───────────── */
function addDoc(name, text) {
  text = text.replace(/\u0000/g, "").trim();
  if (!text) return toast(`“${name}” has no readable text (scanned PDF? OCR is on the roadmap).`);
  const existing = state.docs.findIndex((d) => d.name === name);
  const doc = { name, text, docType: detectDocType(name, text) };
  if (existing >= 0) state.docs[existing] = doc;
  else state.docs.push(doc);
  renderDocs();
  save();
}

function renderDocs() {
  const list = $("#docList");
  list.innerHTML = state.docs
    .map((d, i) => {
      const clauses = segment(d.text, d.docType).length;
      const read = state.bb?.documents?.find((x) => x.name === d.name)?.read_status === "fully_read";
      return `<li>
        <div class="doc-icon">${d.name.split(".").pop().slice(0, 4).toUpperCase()}</div>
        <div><div class="doc-name">${esc(d.name)}</div>
          <div class="doc-meta"><span class="chip ${d.docType}">${d.docType}</span>${clauses} clauses${read ? " · ✓ read" : ""}</div></div>
        <button class="doc-x" data-remove="${i}" aria-label="Remove ${esc(d.name)}">×</button>
      </li>`;
    })
    .join("");
  $("#btnRun").disabled = !state.docs.length || state.running;
}

async function readFile(file) {
  if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") return readPdf(file);
  return file.text();
}

let pdfjsReady;
function loadPdfJs() {
  if (!pdfjsReady) {
    pdfjsReady = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
      s.onload = () => {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
        resolve(window.pdfjsLib);
      };
      s.onerror = () => reject(new Error("Could not load the PDF reader."));
      document.head.appendChild(s);
    });
  }
  return pdfjsReady;
}

async function readPdf(file) {
  const pdfjs = await loadPdfJs();
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const content = await (await pdf.getPage(p)).getTextContent();
    let lastY = null;
    let line = "";
    const lines = [];
    for (const item of content.items) {
      const y = Math.round(item.transform[5]);
      if (lastY !== null && Math.abs(y - lastY) > 3) {
        lines.push(line.trim());
        line = "";
      }
      line += item.str + (item.hasEOL ? "\n" : " ");
      lastY = y;
    }
    lines.push(line.trim());
    pages.push(lines.join("\n"));
  }
  return pages.join("\n\n");
}

async function handleFiles(files) {
  for (const f of files) {
    try {
      toast(`Reading ${f.name}…`);
      addDoc(f.name, await readFile(f));
    } catch (err) {
      toast(`Could not read ${f.name}: ${err.message}`);
    }
  }
}

async function loadSample() {
  state.docs = [];
  $("#societyName").value = "Sunrise Vista CHS (fictional sample)";
  for (const name of SAMPLE_FILES) {
    const res = await fetch(`samples/${name}`);
    addDoc(name, await res.text());
  }
  await run();
}

/* ───────────── swarm run with live playback ───────────── */
async function run() {
  if (!state.docs.length || state.running) return;
  state.running = true;
  document.body.classList.add("audited");
  $("#btnRun").disabled = true;
  const log = $("#swarmLog");
  log.innerHTML = "";
  const pill = $("#iterPill");
  pill.classList.add("live");
  resetKpis();

  const events = [];
  const bb = runSwarm(state.docs, { onEvent: (e) => events.push(e) });
  const labels = { plan: "plan", read: "read", analyse: "analyse", cross: "cross", converge: "done" };
  let iter = 0;
  for (const e of events) {
    if (e.phase !== "read" || iter < 2) iter = { plan: 1, read: 2, analyse: 3, cross: 4, converge: 5 }[e.phase];
    pill.textContent = `iteration ${iter}/5`;
    log.insertAdjacentHTML("beforeend", `<li><span class="ph">${labels[e.phase]}</span><span>${esc(e.message)}</span></li>`);
    await sleep(e.phase === "read" ? 260 : 420);
  }
  pill.classList.remove("live");
  pill.textContent = "converged";
  state.bb = bb;
  state.running = false;
  renderAll();
  save();
}

/* ───────────── rendering ───────────── */
function resetKpis() {
  for (const id of ["kpiScore", "kpiBreaches", "kpiConflicts", "kpiMoney", "kpiEntries"]) $(`#${id}`).textContent = "…";
  $("#ringFg").style.strokeDashoffset = 314;
}

function renderAll() {
  renderDocs();
  const bb = state.bb;
  $("#btnExport").disabled = !bb;
  if (!bb) return;
  $("#emptyState").hidden = true;
  const score = complianceScore(bb);
  const breaches = bb.entries.filter((e) => tagValue(e, "verdict") === "fail" && tagValue(e, "binding") === "true");
  const conflicts = bb.entries.filter((e) => tagValue(e, "kind") === "contradiction");
  const calc = bb.entries.find((e) => e.type === "calculation");
  $("#kpiScore").textContent = `${score.pct}%`;
  const ring = $("#ringFg");
  ring.style.strokeDashoffset = 314 - (314 * score.pct) / 100;
  ring.style.stroke = score.pct >= 80 ? "var(--ok)" : score.pct >= 50 ? "var(--warn)" : "var(--danger)";
  $("#kpiBreaches").textContent = breaches.length;
  $("#kpiConflicts").textContent = conflicts.length;
  $("#kpiMoney").textContent = calc ? inr(Number(tagValue(calc, "excess"))) : "—";
  $("#kpiEntries").textContent = bb.entries.length;
  if (!$("#swarmLog li:not(.muted)")) {
    $("#swarmLog").innerHTML = `<li><span class="ph">done</span><span>Restored blackboard ${esc(bb.id)} — ${summarize(bb).total_entries} entries</span></li>`;
    $("#iterPill").textContent = "converged";
  }
  renderFindings();
  renderSignals();
  renderGraph(Number($("#iterSlider").value));
  const society = $("#societyName").value || "the society";
  $("#resolutionText").textContent = gbmResolution(bb, society);
  $("#memoText").textContent = auditMarkdown(bb, society);
}

function sevOf(e) {
  const s = tagValue(e, "severity");
  if (tagValue(e, "verdict") === "pass") return ["ok", "compliant"];
  if (tagValue(e, "binding") === "false") return ["draft", "draft bye-law"];
  return [s, s];
}

function card(e, kind) {
  const [sev, sevLabel] = kind === "contradiction" ? ["high", "contradiction"] : kind === "calculation" ? ["ok", "calculated"] : kind === "gap" ? ["low", "gap"] : sevOf(e);
  const citation = tagValue(e, "citation");
  const ev = e.source
    ? `<button class="evidence" data-entry="${e.id}">“${esc(e.source.evidence)}”<span class="src">${esc(e.source.document)} · ${esc(e.source.section)}</span></button>`
    : "";
  return `<article class="card ${kind}">
    <div class="card-top"><span class="card-title">${esc(e.label.replace(/^(Breach|Behind draft|Compliant|Contradiction) · /, ""))}</span><span class="sev ${sev}">${esc(sevLabel)}</span></div>
    <p>${esc(e.content)}</p>${ev}
    <div class="cite-row">${citation ? `<span class="cite">${esc(citation)}</span>` : ""}<button class="cite id" data-entry="${e.id}">${esc(e.id)}</button>${e.contradicts_entries.length ? `<span class="cite id">contradicts ${e.contradicts_entries.length}</span>` : ""}${e.supports_entries.length ? `<span class="cite id">supported by ${e.supports_entries.length}</span>` : ""}</div>
  </article>`;
}

function renderFindings() {
  const bb = state.bb;
  const rank = { critical: 0, high: 1, medium: 2, low: 3 };
  const breaches = bb.entries.filter((e) => tagValue(e, "verdict") === "fail" && tagValue(e, "binding") === "true").sort((a, b) => rank[tagValue(a, "severity")] - rank[tagValue(b, "severity")]);
  const groups = [
    ["What it costs", bb.entries.filter((e) => e.type === "calculation"), "calculation"],
    ["Breaches of the 2026 Rules", breaches, "breach"],
    ["Documents that contradict each other", bb.entries.filter((e) => tagValue(e, "kind") === "contradiction"), "contradiction"],
    ["Behind the Draft Model Bye-laws 2026 (advisory)", bb.entries.filter((e) => tagValue(e, "verdict") === "fail" && tagValue(e, "binding") === "false"), "draft"],
    ["No evidence found", bb.entries.filter((e) => e.type === "gap"), "gap"],
    ["Compliant", bb.entries.filter((e) => tagValue(e, "verdict") === "pass"), "pass"],
  ];
  $("#findings").innerHTML = groups
    .filter(([, list]) => list.length)
    .map(([title, list, kind]) => `<section class="group"><h3>${esc(title)} <span class="count">${list.length}</span></h3>${list.map((e) => card(e, kind)).join("")}</section>`)
    .join("");
}

function renderSignals() {
  const bb = state.bb;
  const entryLabel = (id) => bb.entries.find((e) => e.id === id)?.label || "";
  $("#signals").innerHTML =
    `<p class="muted small">Signals are the questions the planner and cross-checker put on the board. Each is closed by the entry that answers it — or expires as an explicit gap.</p>` +
    bb.signals
      .map((s) => `<div class="signal"><span class="sig-dot ${s.status}"></span><div><div>${esc(s.content)}</div><div class="sig-type">${s.type} · ${s.priority} · opened in iteration ${s.iteration_created}${s.addressed_by ? ` · → <a href="#" data-entry="${s.addressed_by}">${esc(entryLabel(s.addressed_by))}</a>` : ""}</div></div><span class="sig-type">${s.status}</span></div>`)
      .join("");
}

/* ───────────── graph (tiny force layout, no deps) ───────────── */
const COLORS = { observation: "#3657c9", analysis: "#d6453d", calculation: "#1f8a5b", strategy: "#131a2e", gap: "#a8a395" };
let layoutCache = null;

function layout(bb, W, H) {
  const nodes = bb.entries.map((e, i) => ({ id: e.id, e, x: W / 2 + Math.cos(i * 2.4) * (80 + i * 4), y: H / 2 + Math.sin(i * 2.4) * (60 + i * 3), vx: 0, vy: 0 }));
  const idx = new Map(nodes.map((n, i) => [n.id, i]));
  const links = [];
  for (const e of bb.entries) {
    for (const t of e.supports_entries) if (idx.has(t)) links.push({ s: idx.get(e.id), t: idx.get(t), kind: "supports" });
    for (const t of e.contradicts_entries) if (idx.has(t) && e.type !== "observation") links.push({ s: idx.get(e.id), t: idx.get(t), kind: "contradicts" });
  }
  // Fruchterman–Reingold with cooling and bounded steps.
  const k = Math.sqrt((W * H) / nodes.length) * 0.55;
  let temp = W / 8;
  for (let step = 0; step < 300; step++) {
    for (const n of nodes) { n.dx = 0; n.dy = 0; }
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j];
        const dx = a.x - b.x, dy = a.y - b.y;
        const d = Math.sqrt(dx * dx + dy * dy) || 0.1;
        const f = (k * k) / d;
        a.dx += (dx / d) * f; a.dy += (dy / d) * f;
        b.dx -= (dx / d) * f; b.dy -= (dy / d) * f;
      }
    }
    for (const l of links) {
      const a = nodes[l.s], b = nodes[l.t];
      const dx = a.x - b.x, dy = a.y - b.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 0.1;
      const f = (d * d) / k;
      a.dx -= (dx / d) * f; a.dy -= (dy / d) * f;
      b.dx += (dx / d) * f; b.dy += (dy / d) * f;
    }
    for (const n of nodes) {
      n.dx += (W / 2 - n.x) * 0.9; n.dy += (H / 2 - n.y) * 1.2; // gravity keeps orphans in view
      const d = Math.sqrt(n.dx * n.dx + n.dy * n.dy) || 1;
      const m = Math.min(d, temp);
      n.x = Math.max(30, Math.min(W - 140, n.x + (n.dx / d) * m));
      n.y = Math.max(24, Math.min(H - 24, n.y + (n.dy / d) * m));
    }
    temp *= 0.975;
  }
  return { nodes, links };
}

function renderGraph(maxIter) {
  const svg = $("#graph");
  if (!state.bb || $("#tab-graph").hidden) return;
  const W = svg.clientWidth || 800, H = svg.clientHeight || 560;
  if (!layoutCache || layoutCache.bb !== state.bb || layoutCache.W !== W) layoutCache = { bb: state.bb, W, ...layout(state.bb, W, H) };
  const { nodes, links } = layoutCache;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const vis = (n) => n.e.iteration <= maxIter;
  const r = (e) => (e.type === "strategy" ? 13 : e.type === "calculation" ? 12 : e.type === "analysis" ? 9 : 7);
  svg.innerHTML =
    links
      .filter((l) => vis(nodes[l.s]) && vis(nodes[l.t]))
      .map((l) => `<line x1="${nodes[l.s].x}" y1="${nodes[l.s].y}" x2="${nodes[l.t].x}" y2="${nodes[l.t].y}" stroke="${l.kind === "contradicts" ? "#d98a00" : "#c9c4b4"}" stroke-width="${l.kind === "contradicts" ? 2 : 1}" ${l.kind === "contradicts" ? 'stroke-dasharray="4 3"' : ""}/>`)
      .join("") +
    nodes
      .filter(vis)
      .map((n) => {
        const pass = tagValue(n.e, "verdict") === "pass";
        const fill = n.e.type === "analysis" && pass ? "#1f8a5b" : n.e.type === "analysis" && tagValue(n.e, "binding") === "false" ? "#7b4fd1" : tagValue(n.e, "kind") === "contradiction" ? "#d98a00" : COLORS[n.e.type];
        const label = n.e.type === "observation" ? "" : n.e.label.replace(/^(Breach|Behind draft|Compliant|Contradiction|No evidence) · /, "").split(" · ")[0].slice(0, 26);
        return `<g class="node" data-entry="${n.id}"><circle cx="${n.x}" cy="${n.y}" r="${r(n.e)}" fill="${fill}" stroke="#fff" stroke-width="2" opacity="${n.e.status === "disputed" ? 0.55 : 1}"><title>${esc(n.e.label)}</title></circle>${label ? `<text x="${n.x + r(n.e) + 3}" y="${n.y + 3}">${esc(label)}</text>` : ""}</g>`;
      })
      .join("");
}

/* ───────────── evidence drawer ───────────── */
function openEntry(id) {
  const bb = state.bb;
  const e = bb?.entries.find((x) => x.id === id);
  if (!e) return;
  $("#drawerType").textContent = `${e.type} · iteration ${e.iteration} · ${e.created_by}`;
  $("#drawerTitle").textContent = e.label;
  const related = (ids, title) =>
    ids.length ? `<h4>${title}</h4><ul>${ids.map((r) => `<li><a href="#" data-entry="${r}">${esc(bb.entries.find((x) => x.id === r)?.label || r)}</a></li>`).join("")}</ul>` : "";
  let docHtml = "";
  if (e.source) {
    const doc = state.docs.find((d) => d.name === e.source.document);
    const m = e.source.section.match(/lines (\d+)[–-](\d+)/);
    if (doc && m) {
      const [a, b] = [Number(m[1]), Number(m[2])];
      const lines = doc.text.replace(/\r\n?/g, "\n").split("\n");
      const from = Math.max(1, a - 4), to = Math.min(lines.length, b + 4);
      docHtml = `<h4>In the document</h4><div class="doc-view">${lines
        .slice(from - 1, to)
        .map((l, i) => `<div class="ln ${from + i >= a && from + i <= b ? "hl" : ""}"><span>${from + i}</span><span>${esc(l) || " "}</span></div>`)
        .join("")}</div>`;
    }
  }
  $("#drawerBody").innerHTML = `
    <p>${esc(e.content)}</p>
    <dl class="kv">
      <dt>Entry</dt><dd><code>${e.id}</code></dd>
      <dt>Confidence</dt><dd>${Math.round(e.confidence * 100)}%</dd>
      <dt>Status</dt><dd>${e.status}</dd>
      ${e.source ? `<dt>Source</dt><dd>${esc(e.source.document)} — ${esc(e.source.section)}</dd><dt>Evidence</dt><dd>“${esc(e.source.evidence)}”</dd>` : ""}
      <dt>Tags</dt><dd>${e.tags.map((t) => `<code>${esc(t)}</code>`).join(" ")}</dd>
    </dl>
    ${docHtml}
    ${related(e.supports_entries, "Supported by")}
    ${related(e.contradicts_entries, "Contradicts")}
    ${related(bb.entries.filter((x) => x.supports_entries.includes(e.id)).map((x) => x.id), "Used by")}`;
  $("#drawer").hidden = false;
}

/* ───────────── ask the board ───────────── */
const STOP = new Set("the a an of to in on is are can we our my me i what which do does for and or with be by it this that how much".split(" "));
function retrieve(q, k = 5) {
  const terms = q.toLowerCase().split(/[^a-z0-9%₹.]+/).filter((t) => t && !STOP.has(t));
  const syn = { interest: ["interest", "21", "12", "arrears", "dues"], legally: ["rule", "106c", "cap"], contradict: ["contradiction", "disagree"], agenda: ["gbm", "agenda", "converged", "resolution"], charge: ["charges", "interest"] };
  const expanded = terms.flatMap((t) => [t, ...(Object.entries(syn).find(([k2]) => t.startsWith(k2))?.[1] || [])]);
  const scored = state.bb.entries
    .filter((e) => e.type !== "observation" || /bill|charge|interest/.test(q.toLowerCase()))
    .map((e) => {
      const hay = `${e.label} ${e.content} ${e.tags.join(" ")}`.toLowerCase();
      let s = expanded.reduce((acc, t) => acc + (hay.includes(t) ? 1 : 0), 0);
      if (e.type === "calculation" || tagValue(e, "kind") === "contradiction") s += 0.5;
      if (e.type === "strategy" && /agenda|gbm|next/.test(q.toLowerCase())) s += 3;
      return { e, s };
    })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s);
  return scored.slice(0, k).map((x) => x.e);
}

async function ask(q) {
  if (!state.bb) return toast("Run the swarm first.");
  const out = $("#answer");
  const hits = retrieve(q);
  const hitHtml = hits.map((e) => `<div class="a-hit" data-entry="${e.id}"><b>${esc(e.label)}</b><br/>${esc(e.content.slice(0, 220))}${e.content.length > 220 ? "…" : ""} <code>[${e.id}]</code></div>`).join("");
  if (state.llm.provider === "none" || !state.llm.key) {
    out.innerHTML = hits.length ? `<div class="a-text">Most relevant cited entries on the board:</div>${hitHtml}` : `<div class="a-text">Nothing on the board matches that yet. Try “interest”, “non-occupancy”, “redevelopment”.</div>`;
    return;
  }
  out.innerHTML = `<div class="a-text">Thinking with ${esc(state.llm.model || state.llm.provider)}…</div>`;
  try {
    const text = await askModel(state.llm, q, state.bb);
    out.innerHTML = `<div class="a-text">${esc(text).replace(/\[(e_[\w]+)\]/g, '<a href="#" data-entry="$1">[$1]</a>')}</div>${hitHtml}`;
  } catch (err) {
    out.innerHTML = `<div class="a-text">Model call failed (${esc(err.message)}). Offline answer:</div>${hitHtml}`;
  }
}

/* ───────────── calculator ───────────── */
function calc() {
  const principal = Number($("#cPrincipal").value) || 0;
  const rate = Number($("#cRate").value) || 0;
  const months = Number($("#cMonths").value) || 0;
  const r = overchargeEstimate({ principal, rate, months });
  $("#calcOut").innerHTML =
    rate > 12
      ? `At ${rate}%: <b>${inr(r.billed)}</b>. Rule 106C-12 ceiling (12%): <b>${inr(r.legal)}</b>. Excess: <b>${inr(r.excess)}</b>.`
      : `At ${rate}%: ${inr(r.billed)} — within the 12% ceiling of Rule 106C-12.`;
}

/* ───────────── export ───────────── */
function download(name, text, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function exportAs(kind) {
  const bb = state.bb;
  const society = $("#societyName").value || "the society";
  if (kind === "state") download("state.json", JSON.stringify(bb, null, 2), "application/json");
  if (kind === "audit") download("societylens-audit.md", auditMarkdown(bb, society), "text/markdown");
  if (kind === "resolution") download("gbm-resolution-draft.txt", gbmResolution(bb, society));
  if (kind === "state") toast("Put it in .blackboard/<id>/state.json and open with blackboard-mcp to continue in Claude Code or Codex.");
}

/* ───────────── misc ui ───────────── */
let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3600);
}

function switchTab(name) {
  $$(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
  $$(".tab-body").forEach((b) => (b.hidden = b.id !== `tab-${name}`));
  if (name === "graph") renderGraph(Number($("#iterSlider").value));
}

function bind() {
  $("#rulebookChip").title = RULEBOOK_VERSION;
  $("#btnSample").addEventListener("click", loadSample);
  $("#btnRun").addEventListener("click", run);
  $("#fileInput").addEventListener("change", (e) => handleFiles([...e.target.files]).then(() => (e.target.value = "")));
  const dz = $("#dropzone");
  for (const target of [dz, document.body]) {
    target.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("over"); });
    target.addEventListener("dragleave", () => dz.classList.remove("over"));
    target.addEventListener("drop", (e) => { e.preventDefault(); dz.classList.remove("over"); document.body.classList.add("audited"); handleFiles([...e.dataTransfer.files]); });
  }
  $("#btnPaste").addEventListener("click", () => {
    const text = $("#pasteText").value;
    addDoc($("#pasteName").value.trim() || `pasted-${state.docs.length + 1}.txt`, text);
    $("#pasteText").value = "";
    $("#pasteName").value = "";
  });
  $("#btnClear").addEventListener("click", () => {
    state.docs = [];
    state.bb = null;
    layoutCache = null;
    try { localStorage.removeItem(STORE_KEY); } catch { /* ignore */ }
    location.reload();
  });
  $("#docList").addEventListener("click", (e) => {
    const i = e.target.dataset.remove;
    if (i !== undefined) {
      state.docs.splice(Number(i), 1);
      renderDocs();
      save();
    }
  });
  $$(".tab").forEach((t) => t.addEventListener("click", () => switchTab(t.dataset.tab)));
  $("#iterSlider").addEventListener("input", (e) => {
    const v = Number(e.target.value);
    $("#iterLabel").textContent = `${v} · ${["", "planner", "readers", "analysts", "cross-checker", "converged"][v]}`;
    renderGraph(v);
  });
  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-entry]");
    if (el) {
      e.preventDefault();
      openEntry(el.dataset.entry);
    }
    const copy = e.target.closest("[data-copy]");
    if (copy) navigator.clipboard?.writeText($(`#${copy.dataset.copy}`).textContent).then(() => toast("Copied"));
    if (!e.target.closest(".menu")) $("#exportMenu").hidden = true;
  });
  $("#drawerClose").addEventListener("click", () => ($("#drawer").hidden = true));
  document.addEventListener("keydown", (e) => e.key === "Escape" && ($("#drawer").hidden = true));
  $("#btnExport").addEventListener("click", () => ($("#exportMenu").hidden = !$("#exportMenu").hidden));
  $$("#exportMenu [data-export]").forEach((b) => b.addEventListener("click", () => exportAs(b.dataset.export)));
  $("#askForm").addEventListener("submit", (e) => { e.preventDefault(); ask($("#askInput").value); });
  $$("#askSuggest button").forEach((b) => b.addEventListener("click", () => { $("#askInput").value = b.textContent; ask(b.textContent); }));
  $("#calcForm").addEventListener("input", calc);
  $("#societyName").addEventListener("change", () => { save(); if (state.bb) renderAll(); });
  $("#btnSettings").addEventListener("click", () => {
    $("#llmProvider").value = state.llm.provider;
    $("#llmBase").value = state.llm.base;
    $("#llmModel").value = state.llm.model;
    $("#llmKey").value = state.llm.key;
    $("#settings").showModal();
  });
  $("#llmSave").addEventListener("click", () => {
    state.llm = { provider: $("#llmProvider").value, base: $("#llmBase").value.trim(), model: $("#llmModel").value.trim(), key: $("#llmKey").value.trim() };
    $("#askMode").textContent = state.llm.provider === "none" || !state.llm.key ? "offline · cites entries" : `${state.llm.model || state.llm.provider} · grounded`;
  });
  window.addEventListener("resize", () => { layoutCache = null; renderGraph(Number($("#iterSlider").value)); });
}

bind();
restore();
renderAll();
calc();
if (new URLSearchParams(location.search).has("demo")) loadSample();
