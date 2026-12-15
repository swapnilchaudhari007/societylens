#!/usr/bin/env node
// SocietyLens CLI — run the swarm on text files and write a blackboard-mcp state file.
//
//   node cli/societylens.mjs samples/*.txt
//   node cli/societylens.mjs bye-laws.txt minutes.txt --society "Daffodil B Wing CHS" --out .blackboard
//
// Output: .blackboard/<id>/state.json (open it with `npx @iqidis/blackboard-mcp` → bb_load / bb_export),
// plus audit.md and gbm-resolution.txt next to it.

import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { runSwarm, complianceScore } from "../src/engine/swarm.js";
import { auditMarkdown, gbmResolution } from "../src/engine/report.js";
import { summarize } from "../src/engine/schema.js";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  if (i < 0) return fallback;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const outRoot = opt("--out", ".blackboard");
const society = opt("--society", "the society");
const quiet = args.includes("--quiet") ? (args.splice(args.indexOf("--quiet"), 1), true) : false;

if (!args.length || args.includes("--help")) {
  console.log("Usage: societylens <file.txt> [...] [--society NAME] [--out DIR] [--quiet]");
  process.exit(args.length ? 0 : 1);
}

const docs = args.map((p) => ({ name: basename(p), text: readFileSync(p, "utf8") }));
const bb = runSwarm(docs, { onEvent: (e) => !quiet && console.log(`  [${e.phase}] ${e.message}`) });

const dir = join(outRoot, bb.id);
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "state.json"), JSON.stringify(bb, null, 2));
writeFileSync(join(dir, "audit.md"), auditMarkdown(bb, society));
writeFileSync(join(dir, "gbm-resolution.txt"), gbmResolution(bb, society));

const s = summarize(bb);
const score = complianceScore(bb);
console.log(`\nSocietyLens · ${society}`);
console.log(`  compliance ${score.pct}% · ${s.total_entries} entries · ${JSON.stringify(s.entry_types)}`);
console.log(`  wrote ${dir}/state.json, audit.md, gbm-resolution.txt`);
