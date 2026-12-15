# SocietyLens

**Your housing society's rulebook changed on 18 June 2026. Your bye-laws probably didn't.**

SocietyLens is an open-source, stateful agent swarm that audits a Maharashtra co-operative housing society's own documents (registered bye-laws, AGM/SGM minutes, maintenance bills) against the **Maharashtra Co-operative Societies (Amendment) Rules, 2026 (Chapter XI-B)**. It cites every fact to the clause it came from, flags statutory breaches, surfaces contradictions *between* documents, works out the overcharge in rupees and drafts the resolution for the next general body meeting.

**Live demo:** https://swapnilchaudhari007.github.io/societylens/?demo
**Demo video (2:02):** [media/SocietyLens-demo.mp4](media/SocietyLens-demo.mp4) · **Research deck:** [The Bye-law Lag (PDF)](media/The-Bye-law-Lag-IRYS-Challenge-01.pdf)
**Built on:** the blackboard model of [Stateful Swarms](https://github.com/dl1683/irys-stateful-swarms). The state file is field-for-field compatible with `@iqidis/blackboard-mcp`.

![SocietyLens](docs/screenshot-hero.png)

![Findings with cited evidence](docs/screenshot-findings.png)

---

## Why this exists

| | |
|---|---|
| **1.27 lakh** | registered co-operative housing societies in Maharashtra, home to about 2 crore people |
| **18 Jun 2026** | Chapter XI-B Rules notified. Interest on dues is capped at **12%** (Rule 106C-12) |
| **21%** | the ceiling in the **2014** model bye-laws, which most societies still have registered |
| **FY 2027-28** | earliest expected adoption of the new model bye-laws; each society must pass its own GBM resolution |

For about a year, every society runs on two rulebooks that disagree. Generic "what changed" articles don't help a committee. Each society amended its 2014 bye-laws differently, and the minutes and the billing software often say something else again. **What's needed is a per-society diff, with evidence.** SocietyLens produces one in seconds, in the browser, without uploading anything.

## What it does

1. **Reads** PDFs or text: bye-laws, minutes, bills and notices. pdf.js runs locally.
2. **Builds a blackboard** of typed, provenance-tracked entries: `observation → analysis → calculation → strategy`, plus explicit `gap`s.
3. **Checks 8 binding rules** (interest cap, non-occupancy cap, equal service charges, sinking and repairs funds, education fund, redevelopment majority, video participation). It also checks **4 advisory items** from the Draft Model Bye-laws 2026, clearly labelled as not yet binding.
4. **Cross-checks documents.** For example: the bye-laws say 21%, the AGM resolved 18%, and the bill still charges 21%. The cross-checker flags this as *billing not following the general body's own resolution*.
5. **Prices the harm.** ₹48,000 of arrears × 6 months: billed ₹5,040, legal ceiling ₹2,880, excess **₹2,160** (43% of the interest).
6. **Converges** to a compliance score, a cited audit memo and a **draft GBM resolution**.
7. **Ask the board.** Answers work offline from cited entries. You can optionally connect any OpenAI-compatible endpoint (including a long-context API) or Gemini, with your own key held in memory. The model only sees blackboard entries and must cite entry IDs.
8. **Exports** `state.json` (blackboard-mcp), `audit.md` and the resolution. You can continue the analysis in Claude Code or Codex with `bb_*` tools.

## Quick start

```bash
git clone https://github.com/swapnilchaudhari007/societylens
cd societylens
npm test                       # 11 tests, zero dependencies
python3 -m http.server 5173    # or: npm start → open http://localhost:5173/?demo
```

CLI (Node ≥ 18, no install):

```bash
node cli/societylens.mjs samples/*.txt --society "Sunrise Vista CHS"
#  [plan] Planner opened 13 signals across 12 rule areas
#  [read] Reader finished "bye-laws-excerpt.txt" — 11 clauses, 10 facts
#  ...
#  [converge] Converged at 13% statutory compliance — 44 entries on the board
#  wrote .blackboard/bb_…/state.json, audit.md, gbm-resolution.txt
```

Continue the analysis with any MCP agent:

```bash
claude mcp add blackboard -- npx @iqidis/blackboard-mcp
# The .blackboard/<id>/state.json written above is picked up as-is. Run bb_export for the interactive graph.
```

## Architecture

```
documents ──► segment (clauses + line spans) ──► extract (typed facts + evidence)
                                                        │
  iteration 1  Planner        strategy entry + 13 signals (one per rule area)
  iteration 2  Readers        observation per fact, source = {document, section, evidence}
  iteration 3  Analysts       analysis per (document, value) vs rulebook, with citation and fix
  iteration 4  Cross-checker  contradiction entries + contradicts_entries edges; calculator
  iteration 5  Convergence    unanswered signals become gaps; score; GBM agenda strategy
                                                        │
                       findings UI · graph with iteration playback · memo · resolution · state.json
```

* `src/engine/schema.js` uses the blackboard-mcp `Entry` / `Signal` / `Document` / `Blackboard` types.
* `src/engine/rulebook.js` holds every check with its rule number, plain-English rule, fix template and source URL.
* `src/engine/extract.js` has deterministic extractors, so results are reproducible and auditable. No model is needed for the audit.
* `src/app.js` is a zero-build vanilla ES-module UI that is GitHub Pages-ready.

More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Design choices

* **Deterministic first.** A managing committee has to defend each finding at a GBM or before the Deputy Registrar. Regex-grade extractors with exact evidence beat an eloquent hallucination. LLMs are optional and only rephrase cited entries.
* **Provenance is mandatory.** Every observation carries `document + section + line span + quote`, and the drawer highlights the lines.
* **Binding and advisory are kept apart.** Draft bye-law items never count toward the compliance score.
* **Private by default.** Nothing leaves the browser unless you configure a model.

## Roadmap

- [ ] Marathi bye-laws and minutes (most registered bye-laws are bilingual)
- [ ] OCR for scanned PDFs (tesseract.js)
- [ ] Diff your bye-laws against the final Model Bye-laws 2026 when they are notified
- [ ] Society-wide overcharge estimate from a defaulters' ledger (CSV)
- [ ] Rule packs for other states (Karnataka, Telangana, Delhi)

## Disclaimer

SocietyLens is not legal advice. It reports what the supplied documents say against the cited rules. Confirm with your Deputy Registrar of Co-operative Societies or an advocate before acting. The sample society ("Sunrise Vista CHS") is fictional.

Rule sources: [TaxGuru: MCS (Amendment) Rules 2026](https://taxguru.in/corporate-law/maharashtra-overhauls-co-operative-housing-society-rules.html) · [Moneylife: Draft Model Bye-laws 2026](https://www.moneylife.in/article/maharashtra-puts-draft-model-byelaws-for-housing-societies-up-for-public-comments-what-is-set-to-change/81379.html) · [FPJ: 1.27 lakh societies](https://www.freepressjournal.in/mumbai/maharashtra-notifies-new-co-operative-housing-society-rules-bringing-dedicated-legal-framework)

## License

MIT © 2026 Swapnil Dinkar Chaudhari. Built for **IRYS Prove & Build** (#ProveItWithIRYS).
