# Raise the Baseline

**Can peptides make us learn faster?** A Sundai hack (Peptides: Claims vs Evidence, Nov 29, 2026) by Quilee Simeon and Houlin Yu.

AI gets smarter every year. The human brain doing the steering does not. Neuralink works on bandwidth, the connection between brain and machine. This project works on the baseline: how fast people learn, how long they stay sharp, and how much they keep. Many people are already betting on peptides to do this, mostly on themselves. We check which of these molecules has ever made a healthy person learn faster, and whether any of them could even reach the brain.

## What is here

| Path | What it is |
|---|---|
| `src/audit.js` | The claim auditor: a claim goes in, an evidence card comes out (verdict, studies read, caveats) |
| `src/cli.js` | Run one claim, or a whole gold file in the official scorer's format |
| `src/score.js` | Score a run against a gold file offline: accuracy, macro F1, and the floor to beat |
| `evidence/compounds.csv` | The brain and fatigue peptides we audit, with their PubMed queries |
| `evidence/cognitive-claims.jsonl` | Our gold claims, cognition first, with the reasoning written out for each label |
| `test/` | Tests, with a saved PubMed response so they run offline |

The deck, the evidence tables and the full context file are landing next.

## Run it

```bash
bun src/cli.js "Semax sharpens focus and speeds up learning in healthy adults"
```

Needs [Bun](https://bun.sh). Uses the public PubMed API, no key required.
Set `NCBI_API_KEY` to raise the rate limit from 3 to 10 requests a second; the client
backs off and retries on its own either way.

## Check yourself

```bash
bun test                                                            # offline, no network
bun src/cli.js --gold evidence/cognitive-claims.jsonl --out out/ours.jsonl
bun src/score.js --submission out/ours.jsonl
```

Report **macro F1**, not accuracy. The verdicts are unbalanced, so always answering
`animal_only` already scores 37.5% accuracy on our gold file while being useless; the
scorer prints that floor next to your number so the comparison is honest.

Our gold labels are written by us and every one has `confirmed_by: null`. They are a
starting point, not ground truth. Confirming them against the primary papers is part of
the work, and the scorer warns you until somebody does.

## How a verdict is reached

Retrieval is deterministic PubMed search, so every card lists the queries it ran.
Reading is keyword rules over abstracts, with four habits that stop an auditor from
talking itself into a positive:

- **Read the conclusion, not the whole abstract.** A trial reporting that blood glucose
  "did not differ" is reporting a control variable. Scoring direction off every sentence
  turns a positive trial into a null one.
- **Weigh trials by size.** One small post-hoc positive should not outvote a trial of
  three hundred people that found nothing.
- **Check the study gave the compound.** Trials that measure a molecule as a biomarker
  mention it constantly and test nothing about taking it.
- **Check the population.** A trial in patients does not settle a claim about healthy
  people, and a "healthy control" group does not make a patient trial a study of the healthy.
