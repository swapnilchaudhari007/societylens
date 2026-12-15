# SocietyLens architecture

## Blackboard schema

`src/engine/schema.js` mirrors `packages/blackboard-mcp/src/types.ts` from Stateful Swarms:

| Field | Use in SocietyLens |
|---|---|
| `Entry.type` | `observation` (fact from a clause), `analysis` (rule verdict or contradiction), `calculation` (₹ overcharge), `strategy` (plan / converged agenda), `gap` (no evidence) |
| `Entry.source` | `{ document, section: "Bye-law No. 72 (lines 17–18)", evidence: "<quoted clause>" }` |
| `Entry.tags` | machine-readable facets: `topic:interest_rate`, `value:21`, `doc:bylaws`, `verdict:fail`, `binding:true`, `citation:Rule 106C-12` |
| `supports_entries` | analysis → observations it rests on; calculation → inputs |
| `contradicts_entries` | contradiction ↔ every disagreeing observation |
| `Signal` | one `question` per rule area from the planner; `contradiction_resolution` from the cross-checker; unanswered ones expire as `source_gap` |

Because the schema matches, a `state.json` exported from the browser or the CLI can be dropped into `.blackboard/<id>/` and continued by any MCP agent.

## The loop

1. **Planner (iteration 1).** Writes one strategy entry and opens one signal per rule in `rulebook.js`, plus a precedence question.
2. **Readers (iteration 2).** One reader per document. `segment()` splits text into labelled clauses with line spans. `extractFacts()` runs topic extractors and records an observation for each fact.
3. **Analysts (iteration 3).** Group observations by `(document, value)` and test each group against its check. Writes one analysis per group, with the verdict, citation, plain-English rule and fix. Binding failures mark their observations as `disputed`.
4. **Cross-checker (iteration 4).** Any topic with two or more distinct values across documents becomes a contradiction entry. Precedence for "what members actually pay" is bill > minutes > bye-laws. The calculator prices interest when a bill shows arrears, rate and months.
5. **Convergence (iteration 5).** Signals with no evidence turn into gap entries. The compliance score counts binding rule areas only. A final strategy entry lists the GBM agenda.

## Adding a rule

Add an object to `CHECKS` in `src/engine/rulebook.js` with `topic`, `binding`, `severity`, `citation`, `rule`, `question`, `test(value)`, `fix(value)` and `source`. If the topic is new, add an extractor in `src/engine/extract.js` and a test in `tests/engine.test.mjs`.

## Adding a state

Copy `rulebook.js` to `rulebook.<state>.js` and swap the citations and thresholds. The extractors are mostly state-agnostic.
