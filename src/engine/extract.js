// Deterministic, offline extractors for Maharashtra housing-society documents.
// Each extractor reads one clause and returns typed facts with the exact evidence span.
// No network, no model: reproducible results a managing committee can audit.

const PCT = /(\d+(?:\.\d+)?)\s*(?:%|per\s*cent|percent)/i;
const RUPEES = /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d+)?)/i;

const num = (s) => Number(String(s).replace(/,/g, ""));

function pctNear(text, anchor) {
  // Percentage closest *after* the anchor keyword, else anywhere in clause.
  const idx = text.search(anchor);
  const tail = idx >= 0 ? text.slice(idx) : text;
  const m = tail.match(PCT) || text.match(PCT);
  return m ? { value: num(m[1]), raw: m[0] } : null;
}

function evidenceSpan(text, needle) {
  // Short clauses are quoted whole (minus the heading); long ones around the match.
  const body = text.replace(/^[^\n]*\n/, (h) => (text.indexOf("\n") > 0 && text.length > h.length ? "" : h)).trim() || text;
  if (body.length <= 240) return body.replace(/\s+/g, " ");
  text = body;
  const i = text.toLowerCase().indexOf(String(needle).toLowerCase());
  if (i < 0) return text.length > 220 ? `${text.slice(0, 217)}…` : text;
  const start = Math.max(0, text.lastIndexOf(".", i) + 1);
  let end = text.indexOf(".", i + String(needle).length);
  if (end < 0 || end - start > 260) end = Math.min(text.length, i + 160);
  return text.slice(start, end + 1).trim();
}

export const TOPICS = {
  interest_rate: "Interest on defaulted dues",
  noc: "Non-occupancy charges",
  sinking_fund: "Sinking fund contribution",
  repairs_fund: "Repairs & maintenance fund",
  service_basis: "Basis of service charges",
  education_fund: "Co-op education & training fund",
  redevelopment_majority: "Redevelopment developer selection",
  digital_meetings: "Audio-visual participation in meetings",
  transfer_premium: "Transfer premium",
  pets: "Pets",
  structural_audit: "Structural audit frequency",
  ev_charging: "EV charger installation",
  parking: "Parking allotment",
  arrears: "Arrears outstanding",
};

const extractors = [
  // Interest on defaulted / unpaid dues
  (t) => {
    if (!/interest/i.test(t) || !/(default|unpaid|arrear|due date|overdue|delay)/i.test(t)) return [];
    const p = pctNear(t, /interest|@/i);
    if (!p) return [];
    const months = t.match(/for\s+(\d+)\s+months?/i);
    const amt = t.match(/=\s*(?:rs\.?|₹)\s*([\d,]+)/i);
    const fact = { topic: "interest_rate", value: p.value, unit: "% p.a.", evidence: evidenceSpan(t, p.raw) };
    const out = [fact];
    if (months && amt) out.push({ topic: "interest_charged", value: num(amt[1]), unit: "₹", months: Number(months[1]), rate: p.value, evidence: evidenceSpan(t, amt[0]) });
    return out;
  },
  (t) => {
    if (!/non[-\s]?occupancy/i.test(t)) return [];
    const p = pctNear(t, /non[-\s]?occupancy/i);
    return p ? [{ topic: "noc", value: p.value, unit: "% of service charges", evidence: evidenceSpan(t, p.raw) }] : [];
  },
  (t) => {
    if (!/sinking\s*fund/i.test(t)) return [];
    const p = pctNear(t, /sinking/i);
    return p ? [{ topic: "sinking_fund", value: p.value, unit: "% of construction cost p.a.", evidence: evidenceSpan(t, p.raw) }] : [];
  },
  (t) => {
    if (!/repairs?\s*(and|&)?\s*(maintenance)?\s*fund/i.test(t)) return [];
    const p = pctNear(t, /repairs?/i);
    return p ? [{ topic: "repairs_fund", value: p.value, unit: "% of construction cost p.a.", evidence: evidenceSpan(t, p.raw) }] : [];
  },
  (t) => {
    if (!/service\s*charges?/i.test(t) || /non[-\s]?occupancy/i.test(t)) return [];
    if (/carpet\s*area|per\s*(sq\.?\s*f(ee)?t|square\s*f(ee|oo)t)|sq\.?\s*ft/i.test(t)) {
      const rate = t.match(/(?:rs\.?|₹)\s*([\d.]+)\s*per\s*(?:sq|square)/i);
      return [{ topic: "service_basis", value: "area", rate: rate ? num(rate[1]) : null, unit: "basis", evidence: evidenceSpan(t, rate ? rate[0] : "area") }];
    }
    if (/equally|per\s*(flat|unit)|number\s*of\s*(flats|units)/i.test(t)) return [{ topic: "service_basis", value: "equal", unit: "basis", evidence: evidenceSpan(t, "equal") }];
    return [];
  },
  (t) => {
    if (!/education\s*(and|&)?\s*training\s*fund|education\s*fund/i.test(t)) return [];
    const r = t.match(RUPEES);
    if (r) return [{ topic: "education_fund", value: num(r[1]), unit: "₹ / member / month", evidence: evidenceSpan(t, r[0]) }];
    if (/no\s+(discussion|provision|contribution)|not\s+(discussed|provided)/i.test(t)) return [{ topic: "education_fund", value: "absent", unit: "status", evidence: evidenceSpan(t, "education") }];
    return [];
  },
  (t) => {
    if (!/redevelop/i.test(t) || !/(majority|developer selection|select)/i.test(t)) return [];
    if (/simple\s+majority|majority\s+of\s+members\s+present/i.test(t)) return [{ topic: "redevelopment_majority", value: "simple-present", unit: "rule", evidence: evidenceSpan(t, "majority") }];
    const p = t.match(PCT);
    if (p) return [{ topic: "redevelopment_majority", value: num(p[1]), unit: "% of total members", evidence: evidenceSpan(t, p[0]) }];
    return [];
  },
  (t) => {
    if (!/(audio[-\s]?visual|video\s*conferenc|virtual|online)/i.test(t) || !/(meeting|quorum|attend)/i.test(t)) return [];
    const barred = /(shall\s+not|not\s+be\s+counted|in\s+person\s+only|not\s+permitted)/i.test(t);
    return [{ topic: "digital_meetings", value: barred ? "barred" : "allowed", unit: "status", evidence: evidenceSpan(t, barred ? "not" : "audio") }];
  },
  (t) => {
    if (!/transfer\s*premium|premium\s*on\s*transfer/i.test(t)) return [];
    const r = t.match(RUPEES);
    return r ? [{ topic: "transfer_premium", value: num(r[1]), unit: "₹", evidence: evidenceSpan(t, r[0]) }] : [];
  },
  (t) => {
    if (!/\bpets?\b/i.test(t)) return [];
    const ban = /(no\s+member\s+shall\s+keep|prohibit|not\s+allowed)/i.test(t) && /objection/i.test(t);
    return [{ topic: "pets", value: ban ? "ban-on-objection" : "allowed", unit: "status", evidence: evidenceSpan(t, "pet") }];
  },
  (t) => {
    if (!/structural\s*audit/i.test(t)) return [];
    const y = t.match(/every\s+(\d+)\s+years?/i);
    return y ? [{ topic: "structural_audit", value: Number(y[1]), unit: "years", evidence: evidenceSpan(t, y[0]) }] : [];
  },
  (t) => {
    if (!/\bev\b|electric\s*vehicle|charger/i.test(t)) return [];
    const gated = /(approval|permission)\s+of\s+the\s+general\s+body|without\s+(prior\s+)?approval/i.test(t);
    return [{ topic: "ev_charging", value: gated ? "needs-gb-approval" : "allowed", unit: "status", evidence: evidenceSpan(t, "charger") }];
  },
  (t) => {
    if (!/parking/i.test(t)) return [];
    const multi = /more\s+than\s+one|first[-\s]come/i.test(t);
    return [{ topic: "parking", value: multi ? "fcfs-multi" : "one-per-flat", unit: "status", evidence: evidenceSpan(t, "parking") }];
  },
  (t) => {
    if (!/arrears?\s*(outstanding)?/i.test(t) || /interest/i.test(t)) return [];
    const r = t.match(/=\s*(?:rs\.?|₹)\s*([\d,]+)/i) || t.match(RUPEES);
    return r ? [{ topic: "arrears", value: num(r[1]), unit: "₹", evidence: evidenceSpan(t, r[0]) }] : [];
  },
];

export function extractFacts(clauseText) {
  const facts = [];
  for (const fn of extractors) {
    try {
      facts.push(...fn(clauseText));
    } catch {
      /* one bad extractor never blocks the rest */
    }
  }
  return facts;
}

const VALUE_LABELS = {
  barred: "not allowed / not counted for quorum",
  allowed: "allowed",
  absent: "no provision or contribution recorded",
  "simple-present": "simple majority of members present",
  "ban-on-objection": "banned if any member objects",
  "needs-gb-approval": "requires general-body approval",
  "fcfs-multi": "first-come-first-served, multiple slots per flat",
  "one-per-flat": "one slot per flat first",
};

export function describeFact(f) {
  const name = TOPICS[f.topic] || f.topic;
  if (f.topic === "interest_charged") return `Interest actually charged: ₹${f.value.toLocaleString("en-IN")} at ${f.rate}% p.a. for ${f.months} months`;
  if (f.topic === "service_basis") return `${name}: ${f.value === "area" ? `by carpet area${f.rate ? ` (₹${f.rate}/sq ft/month)` : ""}` : "equal per flat"}`;
  if (typeof f.value === "number") {
    if (f.unit === "₹") return `${name}: ₹${f.value.toLocaleString("en-IN")}`;
    return `${name}: ${f.value}${f.unit.startsWith("%") ? "" : " "}${f.unit}`;
  }
  return `${name}: ${VALUE_LABELS[f.value] || String(f.value).replace(/-/g, " ")}`;
}
