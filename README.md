# Raise the Baseline

**Can peptides make us learn faster?** A Sundai hack (Peptides: Claims vs Evidence, November 29, 2026) by Quilee Simeon and Houlin Yu.

AI is already improving itself, with each model helping to build the next. People want to improve too, and one of the most popular attempts right now is peptides, bought online and chosen from videos. So we asked: do peptides sold for learning help healthy people learn faster? We took twelve public claims, checked each against the studies indexed in PubMed, and checked whether each molecule could even reach the brain. Six of the ten compounds are single peptides; Noopept and Dihexa are small molecules, Cerebrolysin is a peptide mixture and klotho is a protein, and the page marks each.

Two things make the answer sharper than "is there evidence".

**The ladder.** "Smarter" hides six different claims: a marker moves, you feel alert, you score higher on a task you already know, you take in new material faster, you still have it weeks later off the drug, it carries to problems you have never seen. A claim is scored on which rung it asserts, and its studies on which rung they measured. A study one rung down cannot support the claim above it.

**The reading.** Searching is not reading. The auditor keeps only the studies that gave the compound to people, in the population the claim is about, and measured the claimed outcome. Then it reads whether the result on that outcome was positive, null or the other way. Every card says what was searched, what was read, and what was discarded.

## What is here

| Path | What it is |
|---|---|
| `site/index.html` | The demo: who is already taking these and on what evidence, the drop (each claim from its promise down to what studies in people show), a step-by-step walk through any claim, the molecule table with structure cards, a live checker you can type a claim into, and the score against the organisers' answers |
| `site/img/mol/` | Structure drawings from PubChem, shown on the molecule cards |
| `site/structure.html` | Has anyone seen it bind? For each molecule, the solved Protein Data Bank structure of it in what it acts on, turnable in 3D, or the fact that none exists ([live](https://qsimeon.github.io/raise-the-baseline/site/structure.html)). Data in `evidence/structures.json` |
| `site/slides.html` | Fifteen slides on the same data ([live](https://qsimeon.github.io/raise-the-baseline/site/slides.html), [PDF](site/raise-the-baseline-slides.pdf)) |
| `src/audit.js` | The auditor. A claim goes in, an evidence card comes out: verdict, studies read, caveats |
| `src/cli.js` | Audit one claim, or a whole labelled file in the official scorer's format |
| `scripts/baseline.js` | The same auditor deciding from record counts instead of reading abstracts |
| `scripts/build-site-data.js` | Turns the runs and the scorer output into the one file the page reads |
| `evidence/compounds.csv` | The brain and fatigue compounds audited here, with their PubMed queries |
| `evidence/cognitive-claims.jsonl` | Twelve claims in the words vendors, forums and the news use |
| `evidence/plausibility.json` | Houlin's six biology steps: defined, standard, body, brain, target, person |
| `test/` | Tests, with a saved PubMed response so they run offline |
| `CONTEXT.md` | Everything a teammate or an agent needs to pick this up |

## Run it

```bash
bun install            # nothing to install, Bun runs it as is
bun test               # offline, no network
bun src/cli.js "Semax sharpens focus and speeds up learning in healthy adults"

python3 -m http.server 8799 --bind 127.0.0.1   # then open site/index.html
```

Needs [Bun](https://bun.sh). PubMed's public API needs no key.

## Reproduce the scored run

```bash
OFF=../peptide-evidence-hack            # github.com/sergeicu/peptide-evidence-hack, or set PEPHACK_DIR
bun src/cli.js --gold $OFF/data/gold/claims.jsonl --compounds $OFF/data/compounds.csv --out out/official.jsonl
bun scripts/baseline.js --gold $OFF/data/gold/claims.jsonl --compounds $OFF/data/compounds.csv --out out/baseline.jsonl
bun src/cli.js --gold evidence/cognitive-claims.jsonl --out out/cognitive.jsonl
python -m pephack.scoring.claims --submission out/official.jsonl --allow-unconfirmed --json out/score-ours.json
python -m pephack.scoring.claims --submission out/baseline.jsonl --allow-unconfirmed --json out/score-baseline.json
PEPHACK_DIR=$OFF bun scripts/build-site-data.js
```

The scoreboard on the page is read from those two scorer files, so it cannot drift from the run.

## What it does not do

It reads abstracts, not papers, with keyword rules rather than a language model, which is why every card shows its work. It searches PubMed only, so trials that were never published there (AOD-9604) read as no evidence. A registry lookup is the next thing to add. The biology table is filled from drug labels and the papers listed in each row. Unknown means no paper we found measured it. No cell is a measurement of a particular vendor's vial.
