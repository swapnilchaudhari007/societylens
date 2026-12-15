import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { runSwarm, complianceScore, overchargeEstimate, tagValue } from "../src/engine/swarm.js";
import { extractFacts } from "../src/engine/extract.js";
import { segment, detectDocType } from "../src/engine/segment.js";
import { auditMarkdown, gbmResolution } from "../src/engine/report.js";
import { CHECKS } from "../src/engine/rulebook.js";

const samples = readdirSync(new URL("../samples/", import.meta.url))
  .filter((n) => n.endsWith(".txt"))
  .map((name) => ({ name, text: readFileSync(new URL(`../samples/${name}`, import.meta.url), "utf8") }));

test("detects document types", () => {
  assert.equal(detectDocType("x.txt", "REGISTERED BYE-LAWS"), "bylaws");
  assert.equal(detectDocType("x.txt", "MINUTES OF THE ANNUAL GENERAL BODY MEETING"), "minutes");
  assert.equal(detectDocType("nov.txt", "MAINTENANCE BILL\nTotal payable"), "bill");
});

test("segments bye-laws into labelled clauses with line spans", () => {
  const bylaws = samples.find((s) => s.name.startsWith("bye-laws"));
  const clauses = segment(bylaws.text, "bylaws");
  const c72 = clauses.find((c) => c.label === "Bye-law No. 72");
  assert.ok(c72, "Bye-law No. 72 is its own clause");
  assert.match(c72.text, /21 percent/);
  assert.ok(c72.startLine > 0 && c72.endLine >= c72.startLine);
});

test("extracts interest rate and priced interest from a bill line", () => {
  const facts = extractFacts("Interest @ 21% p.a. on arrears for 6 months = Rs. 5,040");
  assert.deepEqual(facts.find((f) => f.topic === "interest_rate").value, 21);
  const charged = facts.find((f) => f.topic === "interest_charged");
  assert.equal(charged.value, 5040);
  assert.equal(charged.months, 6);
});

test("extracts service-charge basis, NOC, funds and meeting rules", () => {
  assert.equal(extractFacts("Service charges shall be divided equally per flat.")[0].value, "equal");
  assert.equal(extractFacts("The service charges shall be shared on the basis of the carpet area at Rs. 3.50 per square feet")[0].value, "area");
  assert.equal(extractFacts("Non-occupancy charges at 25 percent of the service charges").find((f) => f.topic === "noc").value, 25);
  assert.equal(extractFacts("Repairs and Maintenance Fund at 0.75 percent per annum").find((f) => f.topic === "repairs_fund").value, 0.75);
  assert.equal(extractFacts("participation through audio-visual means shall not be counted for quorum at the meeting")[0].value, "barred");
});

test("every check has a citation, a rule, a question and a source", () => {
  for (const c of CHECKS) {
    assert.ok(c.citation && c.rule && c.question && c.source.startsWith("https://"), c.topic);
  }
});

test("swarm converges in 5 iterations with blackboard-mcp compatible state", () => {
  const bb = runSwarm(samples);
  assert.equal(bb.iteration, 5);
  for (const e of bb.entries) {
    assert.ok(["observation", "analysis", "calculation", "strategy", "gap"].includes(e.type));
    assert.ok(["active", "disputed", "superseded", "retracted"].includes(e.status));
    for (const k of ["supports_entries", "contradicts_entries", "supersedes_entries", "addresses_signals", "opens_questions", "tags"]) assert.ok(Array.isArray(e[k]), k);
    if (e.type === "observation") assert.ok(e.source && e.source.evidence && e.source.section, "observations carry evidence");
  }
  for (const s of bb.signals) assert.ok(["question", "convergence_gap", "contradiction_resolution", "source_gap"].includes(s.type));
  assert.ok(bb.documents.every((d) => d.read_status === "fully_read"));
});

test("finds the 12% interest breach, the 18% vs 21% contradiction and prices the overcharge", () => {
  const bb = runSwarm(samples);
  const breach = bb.entries.find((e) => tagValue(e, "topic") === "interest_rate" && tagValue(e, "verdict") === "fail");
  assert.ok(breach);
  assert.match(breach.content, /Rule 106C-12/);
  const contradiction = bb.entries.find((e) => tagValue(e, "kind") === "contradiction" && tagValue(e, "topic") === "interest_rate");
  assert.ok(contradiction && contradiction.contradicts_entries.length >= 3);
  assert.match(contradiction.content, /not following the general body/);
  const calc = bb.entries.find((e) => e.type === "calculation");
  assert.equal(tagValue(calc, "legal_max"), "2880");
  assert.equal(tagValue(calc, "excess"), "2160");
});

test("compliance score only counts binding rules", () => {
  const bb = runSwarm(samples);
  const s = complianceScore(bb);
  assert.equal(s.total, 8);
  assert.equal(s.pass, 1); // only the sinking fund is compliant in the sample
});

test("a compliant society scores 100% and gets no binding resolutions", () => {
  const good = [{
    name: "good-bye-laws.txt",
    text: [
      "REGISTERED BYE-LAWS",
      "Bye-law No. 72 - Interest. A member shall pay simple interest at 12 percent per annum on charges unpaid after the due date.",
      "Bye-law No. 67 - Non-occupancy charges at 10 percent of the service charges.",
      "Bye-law No. 66 - Service charges shall be divided equally per flat.",
      "Bye-law No. 13 - The Sinking Fund at 0.25 percent and the Repairs and Maintenance Fund at 0.75 percent of construction cost.",
    ].join("\n\n"),
  }];
  const bb = runSwarm(good);
  assert.equal(complianceScore(bb).pct, 100);
  assert.doesNotMatch(gbmResolution(bb), /RESOLVED THAT, in conformity with Rule/);
  assert.ok(bb.entries.some((e) => e.type === "gap"), "missing topics become explicit gaps");
});

test("overcharge estimator", () => {
  assert.deepEqual(overchargeEstimate({ principal: 48000, rate: 21, months: 6 }), { billed: 5040, legal: 2880, excess: 2160 });
  assert.equal(overchargeEstimate({ principal: 10000, rate: 10, months: 12 }).excess, 0);
});

test("audit memo cites entries and carries the not-legal-advice notice", () => {
  const bb = runSwarm(samples);
  const md = auditMarkdown(bb, "Sunrise Vista CHS");
  assert.match(md, /Not legal advice/);
  assert.match(md, /\[e_\d{4}_/);
  assert.match(md, /Statutory breaches/);
});
