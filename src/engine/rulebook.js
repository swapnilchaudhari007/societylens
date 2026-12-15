// The statutory rulebook SocietyLens checks against.
// Binding: Maharashtra Co-operative Societies (Amendment) Rules, 2026 — Chapter XI-B,
// notified 18 June 2026 (Rules 106C-1 to 106C-14).
// Advisory: Draft Model Bye-laws 2026 (not yet notified; shown as "draft" only).
// Every check carries its citation so the board never states a rule without a source.
// Not legal advice — a committee should confirm with the Registrar / an advocate.

export const RULEBOOK_VERSION = "MCS (Amendment) Rules 2026 · notified 18-Jun-2026 · checked Dec-2026";

export const SOURCES = {
  rules2026: "https://taxguru.in/corporate-law/maharashtra-overhauls-co-operative-housing-society-rules.html",
  rules2026text: "https://taxguru.in/corporate-law/maharashtra-co-operative-societies-amendment-rules-2026.html",
  draftByelaws: "https://www.moneylife.in/article/maharashtra-puts-draft-model-byelaws-for-housing-societies-up-for-public-comments-what-is-set-to-change/81379.html",
};

export const CHECKS = [
  {
    topic: "interest_rate",
    binding: true,
    severity: "critical",
    citation: "Rule 106C-12",
    rule: "Simple interest on defaulted dues is fixed by the general body, up to a maximum of 12% per annum.",
    question: "What rate of interest does the society charge on defaulted dues, and who fixed it?",
    test: (v) => typeof v === "number" && v <= 12,
    fix: (v) => `Reduce interest on defaulted dues from ${v}% to not more than 12% p.a. simple.`,
    source: SOURCES.rules2026,
  },
  {
    topic: "noc",
    binding: true,
    severity: "high",
    citation: "Rule 106C-12",
    rule: "Non-occupancy charges are capped at 10% of service charges (excluding municipal taxes).",
    question: "What non-occupancy charge is levied on let-out flats?",
    test: (v) => typeof v === "number" && v <= 10,
    fix: (v) => `Reduce non-occupancy charges from ${v}% to not more than 10% of service charges.`,
    source: SOURCES.rules2026,
  },
  {
    topic: "service_basis",
    binding: true,
    severity: "high",
    citation: "Rule 106C-12",
    rule: "Service charges are divided equally by the number of flats/units, not by carpet area.",
    question: "On what basis are service charges divided between members?",
    test: (v) => v === "equal",
    fix: () => "Re-cast service charges as an equal amount per flat; keep area-based items only where the Rules allow (e.g. funds linked to construction cost).",
    source: SOURCES.rules2026,
  },
  {
    topic: "sinking_fund",
    binding: true,
    severity: "medium",
    citation: "Rule 106C-11",
    rule: "Sinking fund: minimum 0.25% p.a. of each flat's architect-certified construction cost.",
    question: "What is the sinking-fund contribution rate?",
    test: (v) => typeof v === "number" && v >= 0.25,
    fix: (v) => `Raise sinking-fund contribution from ${v}% to at least 0.25% p.a. of construction cost.`,
    source: SOURCES.rules2026,
  },
  {
    topic: "repairs_fund",
    binding: true,
    severity: "high",
    citation: "Rule 106C-11",
    rule: "Repairs & maintenance fund: minimum 0.75% p.a. of each flat's architect-certified construction cost.",
    question: "What is the repairs & maintenance fund contribution rate?",
    test: (v) => typeof v === "number" && v >= 0.75,
    fix: (v) => `Raise repairs-fund contribution from ${v}% to at least 0.75% p.a. of construction cost.`,
    source: SOURCES.rules2026,
  },
  {
    topic: "education_fund",
    binding: true,
    severity: "medium",
    citation: "Rule 106C-7",
    rule: "Societies contribute ₹10 per member per month to the Co-operative Education & Training Fund; members get at least one 3-hour session a year.",
    question: "Does the society contribute to the Co-operative Education & Training Fund?",
    test: (v) => typeof v === "number" && v >= 10,
    fix: () => "Provide ₹10 per member per month to the Co-operative Education & Training Fund and schedule the annual training session.",
    source: SOURCES.rules2026,
  },
  {
    topic: "redevelopment_majority",
    binding: true,
    severity: "critical",
    citation: "Rule 106C-13",
    rule: "Redevelopment meetings need a quorum of two-thirds of total members; developer/contractor selection needs 51% of total members (video participation counts); 14 clear days' notice; meeting must be video recorded.",
    question: "What majority does the society use to select a redevelopment developer?",
    test: (v) => typeof v === "number" && v >= 51,
    fix: () => "Require approval by at least 51% of total members (not of members present) to select a developer, at a meeting with two-thirds quorum, called on 14 clear days' notice and video recorded.",
    source: SOURCES.rules2026,
  },
  {
    topic: "digital_meetings",
    binding: true,
    severity: "medium",
    citation: "Rule 106C-13",
    rule: "Video-conference / audio-visual participation in general body meetings is expressly permitted when recorded with date and time.",
    question: "Can members participate in general body meetings by video?",
    test: (v) => v === "allowed",
    fix: () => "Allow audio-visual participation in general body meetings and count it for quorum, with recorded, time-stamped proceedings.",
    source: SOURCES.rules2026,
  },
  // ---- Advisory: Draft Model Bye-laws 2026 (not binding until notified and adopted by GBM) ----
  {
    topic: "structural_audit",
    binding: false,
    severity: "medium",
    citation: "Draft Model Bye-laws 2026",
    rule: "Draft proposes a structural audit every 5 years for buildings aged 15–30 years, and every 3 years for buildings over 30 years.",
    question: "How often is the building structurally audited?",
    test: (v) => typeof v === "number" && v <= 5,
    fix: (v) => `Shorten the structural-audit cycle from every ${v} years to every 5 years (3 years once the building is over 30 years old).`,
    source: SOURCES.draftByelaws,
  },
  {
    topic: "pets",
    binding: false,
    severity: "low",
    citation: "Draft Model Bye-laws 2026",
    rule: "Draft says a society cannot ban pets only because other residents object.",
    question: "Does the society restrict pets?",
    test: (v) => v !== "ban-on-objection",
    fix: () => "Replace the objection-based pet ban with conduct-based rules (hygiene, leashing, nuisance).",
    source: SOURCES.draftByelaws,
  },
  {
    topic: "ev_charging",
    binding: false,
    severity: "low",
    citation: "Draft Model Bye-laws 2026",
    rule: "Draft lets members install private EV chargers at their own cost without general body approval, subject to safety norms.",
    question: "Can members install a private EV charger?",
    test: (v) => v !== "needs-gb-approval",
    fix: () => "Drop the general-body approval requirement for private EV chargers; keep a safety-norm checklist instead.",
    source: SOURCES.draftByelaws,
  },
  {
    topic: "parking",
    binding: false,
    severity: "low",
    citation: "Draft Model Bye-laws 2026",
    rule: "Draft allots one parking space per flat first; extra spaces only afterwards by waiting list, draw or rotation.",
    question: "How are parking slots allotted?",
    test: (v) => v === "one-per-flat",
    fix: () => "Allot one slot per flat first; distribute any extra slots by waiting list, draw or rotation.",
    source: SOURCES.draftByelaws,
  },
];

export const STATUTORY_INTEREST_CAP = 12;

export function checkFor(topic) {
  return CHECKS.find((c) => c.topic === topic);
}
