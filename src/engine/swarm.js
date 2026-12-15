// SocietyLens swarm — a deterministic port of the Stateful Swarms loop
// (planner → parallel readers → analysts → cross-checker → convergence)
// onto a shared, provenance-tracked blackboard.

import { createBlackboard, createDocument, createEntry, createSignal, addressSignal, summarize } from "./schema.js";
import { segment, detectDocType } from "./segment.js";
import { extractFacts, describeFact, TOPICS } from "./extract.js";
import { CHECKS, checkFor, STATUTORY_INTEREST_CAP, RULEBOOK_VERSION } from "./rulebook.js";

const DOC_RANK = { bill: 3, minutes: 2, bylaws: 1, notice: 1, other: 0 };
const DOC_NAME = { bylaws: "registered bye-laws", minutes: "general-body minutes", bill: "maintenance bill", notice: "notice", other: "document" };
const SEV_PRIORITY = { critical: "critical", high: "high", medium: "medium", low: "low" };

export const tagValue = (entry, key) => {
  const t = entry.tags.find((x) => x.startsWith(`${key}:`));
  return t ? t.slice(key.length + 1) : undefined;
};
const asValue = (s) => (s !== undefined && s !== "" && !Number.isNaN(Number(s)) ? Number(s) : s);

export function runSwarm(inputDocs, { task, onEvent } = {}) {
  const emit = (phase, message, extra = {}) => onEvent && onEvent({ phase, message, ...extra });
  const bb = createBlackboard(task || "Audit a Maharashtra housing society's documents against the 2026 CHS Rules and find internal contradictions.");
  bb.metadata.rulebook = RULEBOOK_VERSION;

  // ── Iteration 1 · Planner ────────────────────────────────────────────────
  bb.iteration = 1;
  const strategy = createEntry(bb, {
    type: "strategy",
    label: "Plan",
    content: `Read every clause of ${inputDocs.length} document(s); extract typed facts with evidence; test each against Chapter XI-B of the MCS Rules (2026); cross-check bye-laws vs. minutes vs. bills; price the impact; leave explicit gaps where evidence is missing.`,
    created_by: "planner",
    confidence: 1,
    tags: ["phase:plan"],
  });
  const signalByTopic = {};
  for (const c of CHECKS) {
    signalByTopic[c.topic] = createSignal(bb, {
      content: c.question,
      origin_entry: strategy.id,
      priority: c.binding ? SEV_PRIORITY[c.severity] : "low",
    });
  }
  const precedenceSignal = createSignal(bb, {
    content: "Where bye-laws, minutes and bills disagree, which one is the society actually applying?",
    origin_entry: strategy.id,
    priority: "high",
  });
  strategy.opens_questions = bb.signals.map((s) => s.id);
  emit("plan", `Planner opened ${bb.signals.length} signals across ${CHECKS.length} rule areas`);

  const docs = inputDocs.map((d) => {
    const docType = d.docType || detectDocType(d.name, d.text);
    const clauses = segment(d.text, docType);
    const doc = createDocument({ name: d.name, text: d.text, sections: clauses.map((c) => c.label) });
    doc.read_status = "unread";
    bb.documents.push(doc);
    return { doc, docType, clauses };
  });

  // ── Iteration 2 · Readers (one per document) ─────────────────────────────
  bb.iteration = 2;
  const observations = [];
  for (const { doc, docType, clauses } of docs) {
    let found = 0;
    for (const clause of clauses) {
      const facts = extractFacts(clause.text);
      for (const f of facts) {
        const e = createEntry(bb, {
          type: "observation",
          label: `${TOPICS[f.topic] || "Interest charged"} — ${clause.label}`,
          content: describeFact(f),
          source: { document: doc.name, section: `${clause.label} (lines ${clause.startLine}–${clause.endLine})`, evidence: f.evidence },
          confidence: docType === "bill" ? 0.85 : 0.9,
          created_by: `reader:${docType}`,
          tags: [`topic:${f.topic}`, `value:${f.value}`, `doc:${docType}`, ...(f.months ? [`months:${f.months}`, `rate:${f.rate}`] : [])],
        });
        observations.push({ entry: e, fact: f, docType, doc });
        found += 1;
      }
      doc.sections_read.push(clause.label);
    }
    doc.read_status = "fully_read";
    emit("read", `Reader finished “${doc.name}” — ${clauses.length} clauses, ${found} facts`, { doc: doc.name });
  }

  // ── Iteration 3 · Compliance analysts ────────────────────────────────────
  bb.iteration = 3;
  const findings = [];
  for (const c of CHECKS) {
    const obs = observations.filter((o) => o.fact.topic === c.topic);
    if (!obs.length) continue;
    // One finding per (document, value): repeated mentions in a bill support the same finding.
    const groups = new Map();
    for (const o of obs) {
      const k = `${o.doc.id}|${o.fact.value}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(o);
    }
    for (const group of groups.values()) {
      const o = group[0];
      const ok = c.test(o.fact.value);
      const a = createEntry(bb, {
        type: "analysis",
        label: `${ok ? "Compliant" : c.binding ? "Breach" : "Behind draft"} · ${TOPICS[c.topic]} · ${DOC_NAME[o.docType]}`,
        content: ok
          ? `${o.entry.content} (${o.entry.source.section.split(" (lines")[0]}) — consistent with ${c.citation}.`
          : `${o.entry.content} in the ${DOC_NAME[o.docType]} (${group.map((g) => g.entry.source.section.split(" (lines")[0]).join(", ")}) conflicts with ${c.citation}. ${c.rule} Fix: ${c.fix(o.fact.value)}`,
        source: o.entry.source,
        confidence: c.binding ? 0.92 : 0.7,
        created_by: "analyst:rules",
        supports_entries: group.map((g) => g.entry.id),
        tags: [`topic:${c.topic}`, `verdict:${ok ? "pass" : "fail"}`, `binding:${c.binding}`, `severity:${c.severity}`, `citation:${c.citation}`, `doc:${o.docType}`],
      });
      if (!ok && c.binding) group.forEach((g) => (g.entry.status = "disputed"));
      findings.push({ check: c, obs: o, analysis: a, ok });
      if (signalByTopic[c.topic].status === "open") addressSignal(signalByTopic[c.topic], a);
    }
  }
  const fails = findings.filter((f) => !f.ok && f.check.binding).length;
  emit("analyse", `Analysts tested ${findings.length} facts against the rulebook — ${fails} statutory breach(es)`);

  // ── Iteration 4 · Cross-checker + calculator ─────────────────────────────
  bb.iteration = 4;
  const byTopic = {};
  for (const o of observations) (byTopic[o.fact.topic] ||= []).push(o);
  let conflicts = 0;
  for (const [topic, list] of Object.entries(byTopic)) {
    const distinct = [...new Set(list.map((o) => String(o.fact.value)))];
    if (distinct.length < 2 || topic === "interest_charged") continue;
    conflicts += 1;
    const sorted = [...list].sort((a, b) => DOC_RANK[b.docType] - DOC_RANK[a.docType]);
    const applied = sorted[0];
    const seen = new Set();
    const parts = list.filter((o) => { const k = `${o.docType}|${o.fact.value}`; if (seen.has(k)) return false; seen.add(k); return true; }).map((o) => `${DOC_NAME[o.docType]}: ${describeFact(o.fact).split(": ").slice(1).join(": ")}`);
    const c = createEntry(bb, {
      type: "analysis",
      label: `Contradiction · ${TOPICS[topic]}`,
      content: `Documents disagree on ${TOPICS[topic].toLowerCase()} — ${parts.join(" · ").replace(/\.$/, "")}. Members are actually charged per the ${DOC_NAME[applied.docType]} (${describeFact(applied.fact).split(": ").slice(1).join(": ")})${list.some((o) => o.docType === "minutes") && applied.docType === "bill" && list.find((o) => o.docType === "minutes").fact.value !== applied.fact.value ? ", so billing is not following the general body's own resolution" : ""}.`,
      source: applied.entry.source,
      confidence: 0.88,
      created_by: "cross-checker",
      contradicts_entries: list.map((o) => o.entry.id),
      tags: [`topic:${topic}`, "kind:contradiction"],
    });
    for (const o of list) {
      for (const p of list) if (p !== o && String(p.fact.value) !== String(o.fact.value) && !o.entry.contradicts_entries.includes(p.entry.id)) o.entry.contradicts_entries.push(p.entry.id);
    }
    createSignal(bb, { type: "contradiction_resolution", content: `Reconcile ${TOPICS[topic].toLowerCase()} across documents (${distinct.join(" vs ")}).`, origin_entry: c.id, priority: checkFor(topic)?.severity === "critical" ? "critical" : "high" });
    if (precedenceSignal.status === "open") addressSignal(precedenceSignal, c);
  }

  // Price the interest overcharge when a bill shows arrears + interest.
  const charged = observations.find((o) => o.fact.topic === "interest_charged");
  const arrears = observations.find((o) => o.fact.topic === "arrears");
  const gbRate = observations.find((o) => o.fact.topic === "interest_rate" && o.docType === "minutes");
  let calc = null;
  if (charged && arrears) {
    const { months, value: chargedAmt } = charged.fact;
    const principal = arrears.fact.value;
    const legalMax = Math.round((principal * STATUTORY_INTEREST_CAP * months) / 1200);
    const excess = chargedAmt - legalMax;
    const gbAmt = gbRate ? Math.round((principal * gbRate.fact.value * months) / 1200) : null;
    calc = createEntry(bb, {
      type: "calculation",
      label: "Interest overcharge on this bill",
      content: `₹${principal.toLocaleString("en-IN")} arrears × ${months} months. Billed ₹${chargedAmt.toLocaleString("en-IN")} (${charged.fact.rate}%). Statutory ceiling at 12% = ₹${legalMax.toLocaleString("en-IN")}${gbAmt !== null ? `; the society's own GBM rate (${gbRate.fact.value}%) = ₹${gbAmt.toLocaleString("en-IN")}` : ""}. Excess over the legal ceiling: ₹${excess.toLocaleString("en-IN")} (${Math.round((excess / chargedAmt) * 100)}% of the interest billed).`,
      source: charged.entry.source,
      confidence: 0.95,
      created_by: "calculator",
      supports_entries: [charged.entry.id, arrears.entry.id, ...(gbRate ? [gbRate.entry.id] : [])],
      tags: ["topic:interest_rate", "kind:calculation", `excess:${excess}`, `legal_max:${legalMax}`, `billed:${chargedAmt}`],
    });
  }
  emit("cross", `Cross-checker found ${conflicts} contradiction(s)${calc ? `; calculator priced the overcharge` : ""}`);

  // ── Iteration 5 · Convergence ────────────────────────────────────────────
  bb.iteration = 5;
  for (const c of CHECKS) {
    const s = signalByTopic[c.topic];
    if (s.status !== "open") continue;
    const g = createEntry(bb, {
      type: "gap",
      label: `No evidence · ${TOPICS[c.topic]}`,
      content: `None of the uploaded documents state the society's position on ${TOPICS[c.topic].toLowerCase()}. ${c.citation}: ${c.rule}`,
      confidence: 0.6,
      created_by: "convergence",
      tags: [`topic:${c.topic}`, `binding:${c.binding}`, `citation:${c.citation}`],
    });
    s.type = "source_gap";
    s.status = "expired";
    s.addressed_by = g.id;
    g.addresses_signals.push(s.id);
  }
  const score = complianceScore(bb);
  const fixes = bb.entries.filter((e) => e.type === "analysis" && tagValue(e, "verdict") === "fail");
  const uniqueFixes = [...new Map(fixes.map((f) => [tagValue(f, "topic"), f])).values()];
  createEntry(bb, {
    type: "strategy",
    label: "Converged · GBM agenda",
    content: `Compliance with binding rules: ${score.pct}% (${score.pass}/${score.total} rule areas). ${uniqueFixes.length} item(s) belong on the next general body agenda.`,
    confidence: 0.85,
    created_by: "convergence",
    supports_entries: uniqueFixes.map((f) => f.id),
    tags: ["phase:converged", `score:${score.pct}`],
  });
  emit("converge", `Converged at ${score.pct}% statutory compliance — ${summarize(bb).total_entries} entries on the board`, { score });
  return bb;
}

export function complianceScore(bb) {
  const topics = {};
  for (const e of bb.entries) {
    if (e.type !== "analysis" || tagValue(e, "binding") !== "true" || !tagValue(e, "verdict")) continue;
    const t = tagValue(e, "topic");
    topics[t] = topics[t] === false ? false : tagValue(e, "verdict") === "pass";
  }
  const total = Object.keys(topics).length;
  const pass = Object.values(topics).filter(Boolean).length;
  return { total, pass, pct: total ? Math.round((pass / total) * 100) : 0 };
}

export function overchargeEstimate({ principal, rate, months, cap = STATUTORY_INTEREST_CAP }) {
  const billed = (principal * rate * months) / 1200;
  const legal = (principal * Math.min(rate, cap) * months) / 1200;
  return { billed: Math.round(billed), legal: Math.round(legal), excess: Math.round(billed - legal) };
}

export { asValue };
