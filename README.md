# Raise the Baseline

**Can peptides make us learn faster?** A Sundai hack (Peptides: Claims vs Evidence, Nov 29, 2026) by Quilee Simeon and Houlin Yu.

AI gets smarter every year. The human brain doing the steering does not. Neuralink works on bandwidth, the connection between brain and machine. This project works on the baseline: how fast people learn, how long they stay sharp, and how much they keep. Many people are already betting on peptides to do this, mostly on themselves. We check which of these molecules has ever made a healthy person learn faster, and whether any of them could even reach the brain.

## What is here

| Path | What it is |
|---|---|
| `src/audit.js` | The claim auditor: a claim goes in, an evidence card comes out (verdict, studies read, caveats) |
| `src/cli.js` | Run one claim, or a whole gold file in the official scorer's format |
| `evidence/compounds.csv` | The brain and fatigue peptides we audit, with their PubMed queries |
| `test/` | Tests, with a saved PubMed response so they run offline |

The deck, the evidence tables and the full context file are landing next.

## Run it

```bash
bun src/cli.js "Semax sharpens focus and speeds up learning in healthy adults"
```

Needs [Bun](https://bun.sh). Uses the public PubMed API, no key required.
