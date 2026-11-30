# Context

Everything a teammate or an agent needs to work on this. Read this file first.

## The hack

Sundai Boston's Biohacking hack ("Peptides: Claims vs Evidence"), Sunday November 29, 2026, at MIT IHQ, run with AGI House SF. Event page: https://www.sundai.club/events/boston/sf-mit-hack-day-peptides-claims-vs-evidence. Two tracks:

- **Track 1, peptides, which is ours.** Build something that checks a peptide claim against public data and says how good the evidence really is. Starter repository: `github.com/sergeicu/peptide-evidence-hack`. Four sub-tracks: an evidence graph for one compound, claim to original source, the safety record, and prediction checks on peptide sequences. We are doing claim to source, extended.
- **Track 2, blood tests.** Turn a 160-test blood panel into the clinical note a doctor would write, scored on a leaderboard built from a US NIH cohort (2007 to 2020). Autolab provides free GPUs.

Why the organisers chose it: in San Francisco a community around the California Peptide Club experiments with peptides outside any regulator. Most of these compounds are imported as research chemicals, so purity, dose and the manufacturer's claims are all unverified. The approved GLP-1 drugs are the counter-example, peptides with real trials behind them.

**Demo rules.** Projects go on a card at `sundai.club` and everyone votes; the top five present for five minutes each. Demos start at 6:30 PM (confirmed by Quilee; the guide's schedule slide says 8 PM). The guide says no slides at the demo, so the demo is the live site. The slides (`site/slides.html`, and a PDF beside it) carry the same data for anyone who reads the project afterwards.

A larger peptide hack may follow in January or February.

## Our angle

The organisers ask whether a peptide claim has evidence. We ask a sharper version, because "does it work" hides six different questions.

AI capability keeps climbing and human capability does not. If people are going to steer, understand and live alongside systems that are getting much more capable, the human baseline has to come up. Neuralink's bet is bandwidth, a wider connection between brain and machine. Ours is the baseline itself: how fast a person learns something genuinely new, how much they keep, whether it transfers. People are already betting on peptides for this, mostly on themselves, so the first honest move is to check what the evidence actually supports.

That gives the project its spine, the **ladder**:

| Rung | What it means |
|---|---|
| Signal | a scan or blood marker changes |
| Alert | feel awake and sharp |
| Perform | score higher on a task you already know |
| Learn | take in new material faster, and recall it later |
| Keep | still have it weeks later, off the drug |
| Transfer | solve problems you have never seen |

The top three are what a higher baseline would mean. Nearly everything sold for your brain is measured on the bottom two, or on nothing. Our auditor scores which rung a claim asserts and which rung its studies actually measured, and refuses to let a lower rung support a higher claim. Delayed recall of a word list is the usual stand-in for Learn and the page says so: it is a stand-in, not mastery of a new skill.

The second half is Houlin's: a claim can also fail on biochemistry before any study matters. Six steps, in `evidence/plausibility.json`: do we know exactly which molecule it is, is what is in the vial made to a known standard, does it survive the body, can it reach the brain, does it bind what the claim says, has it ever worked in a person.

The guide's own checklist ("Do peptides work?", from the California Peptide Club slides) asks five questions: a viable mechanism, evidence in healthy humans, safety data, risks against benefits, an approved alternative. The page answers the first two, names approved products for the fifth, and says plainly that safety and risk are not covered yet.

## What we built

- `src/audit.js`, the auditor. A claim goes in. It finds the compound, works out the asserted rung and the population, builds PubMed queries, counts records, reads abstracts, and returns a verdict with the studies behind it, the caveats, and every query it ran.
- `src/cli.js`, one claim or a whole file. Writes verdicts in the official scorer's format plus full cards.
- `site/index.html`, the demo page, in this order: the question; four facts on who is already taking these (wiki citations, registered trials, one author group, the October 2026 compounding policy); the six kinds of smarter; the drop, a column per claim from its promise down to what studies in people show; a six-step walk through any claim (claim, promise, search, read, which papers fit, what it shows), opened by clicking a column; the molecule table, with structure cards on hover; a live checker that calls PubMed from the browser; the score against the organisers' answers; the unpublished Oxford semaglutide trial and the learning-rate test; the guide's five questions.
- `site/structure.html`, Houlin's page: for each molecule, whether the Protein Data Bank holds a solved structure of it bound to what it acts on, with 3D viewers that load the files from the archive. The data is `evidence/structures.json`; the molecule table's hover cards repeat the one-line answer.
- `site/slides.html`, ten slides on the same data, with the drop and the walk inside them. `site/raise-the-baseline-slides.pdf` is the printed copy. Demos allow no slides, so these are for reading afterwards.
- `evidence/compounds.csv`, fourteen brain and fatigue compounds with their PubMed queries.
- `evidence/cognitive-claims.jsonl`, twelve claims as a vendor or forum would write them.
- `scripts/baseline.js`, the same searches decided from record counts alone, so the page's comparison is a real ablation rather than a claim.
- `test/`, tests over a saved PubMed response, so they run offline.

Verdict names come from the organisers' scorer: `rct_supported`, `human_uncontrolled`, `animal_only`, `contradicted`, `no_evidence_found`, `not_a_factual_claim`.

## What the runs found

Twelve cognitive claims: three supported by trials in people (insulin and oxytocin in healthy adults, Cerebrolysin in patients), one tested in people and failed, one (Noopept) with only a study in patients, six with only animal evidence, one too vague to check. Oxytocin was moved up by hand on Quilee's call: its one matching trial (PMID 33821797, 49 healthy men, crossover) found more correct choices after a rule reversal, which our reader had marked unclear; the full text shows the gain was significant only in men with lower working memory. A 2004 trial our search missed (PMID 15501488) found a dose impaired recall of some words, and the card says so. Noopept was moved up by hand the same way: a 2009 study in patients with mild cognitive disorders compared it with piracetam (PMID 19234797). PubMed lists it as a comparison of two drugs, not a placebo trial, and holds no abstract, which is why our search missed it. Every hand reading is in `BY_HAND` in `scripts/build-site-data.js`.

Of the ten compounds, six are single peptides. Noopept and Dihexa are small molecules, Cerebrolysin is a peptide mixture, klotho is a protein; the page marks each under its name.

The four compounds the forums talk about most for focus and learning, Semax, Selank, Noopept and Dihexa: our searches found no randomised trial in people measuring the gain claimed. The one claim that asserted a lasting gain after stopping has animal evidence only. Intranasal insulin has the most behind it in healthy people: two double-blind trials found better recall of learned words. In the 2004 study of 38 adults, delayed recall was 6.2 words against 2.9 on placebo, and mood also improved. A 2016 study found that one dose before sleep made the next day's new learning worse, and the card shows it.

Around the claims, from the organisers' sources (searched November 29, 2026):

- California Peptide Club wiki: 206 of 209 citations point to videos or social posts; the other three are a paper, a trial-registry search and a company page.
- ClinicalTrials.gov: no registered trial of Semax, Selank, Noopept, Dihexa or Cerebrolysin enrols healthy volunteers and measures memory or thinking.
- Europe PMC: 66 of 210 Semax records and 21 of 70 Selank records carry N. F. Myasoedov as an author.
- HHS, October 30, 2026: interim enforcement discretion for 503A compounding of BPC-157, Epitalon, KPV, MOTS-c, Semax and TB-500. Not an approval.
- Oxford NCT06363487: one dose of semaglutide against placebo in 70 healthy volunteers, randomised and triple-blind, with reward learning as the first outcome. Completed December 11, 2024; no posted results and no paper in PubMed or Europe PMC.
- Yardsticks: Roberts et al. 2020 (PMID 32709551), 47 studies of study drugs in healthy adults, modafinil about 0.12 and methylphenidate about 0.21 standard deviations. Szigeti et al. 2021 (PMID 33648632), 191 self-blinded microdosers, no significant difference from placebo.

On the organisers' own twelve labelled claims, our auditor agrees with 9. Its macro F1 is 0.63, against 0.33 for the same auditor deciding from record counts instead of reading abstracts (same parsing, refusals, searches and widening) and 0.07 for always answering animal_only. It gets 3 of 4 controls: all 3 approved drugs, and not the failed one. The gold labels ship unconfirmed and checking them is part of the task, so the three disagreements are worth reading. The one real miss is AOD-9604, where human trials exist but were never published in PubMed, so a registry lookup is the fix.

## How the auditor decides

Each rule below is pinned by a test, and every card says which rule threw a study out.

1. A compound that a paper only **measured** (serum klotho predicts memory), **blocked** (orexin receptor antagonists) or **genotyped** (the longevity gene klotho) is not that compound given as a treatment.
2. **Reviews** talk about people without studying any, so they are left out of human counts.
3. **Human cells in a dish** are not evidence in people. A record tagged both Humans and Animals, or tagged cultured cells or a cell line, counts as preclinical.
4. A study on a **lower rung** than the claim cannot support it. A follow-up visit during treatment is not evidence that a gain lasted after stopping.
5. A trial "in multiple sclerosis" is a trial **in patients**, however often its abstract says "healthy controls".
6. A win on **another outcome** is not a win on the claimed one. Direction is read from the sentences that name the claimed outcome, so "memory did not improve, mood improved" is a null, and an outcome named only in the opening background sentence does not count.
7. **Intrusive memories** after a trauma film are a symptom, not learning, and a trial of trauma, threat or aversive memories is a model for anxiety.
8. Smaller is good news only for **what the claim wants less of**. "Reduced decline" supports "slows decline"; "reduced cognition" supports nothing.
9. A trial has to report a **benefit** on the claimed outcome. A mixed trial is not support, one positive trial does not outvote two null ones, and an even split is reported as disagreement.
10. A **brain scan with no task** measures Signal, whatever regions it names. A paper describing **how a trial will run** has no results. A study of **learned fear** is a model for anxiety and does not count for a claim about everyday learning.
11. A compound is found **however its name is spelled** (BPC-157, BPC 157, BPC157), and a claim's outcome word is found only as itself or an inflection of it: "heals" finds "healed", never "healthy". A study whose title omits the compound still counts when the abstract says it was **given against placebo**, and "32 healthy, normal-weight subjects" are **healthy people**.
12. A **denial** ("does not", "doesn't", "has no benefit") and a claim naming **two compounds** are refused, because these verdicts say what evidence supports, not what it rules out, and two compounds have two answers.

The counting baseline runs this same auditor with reading switched off, so the comparison on the page isolates what reading adds.

When a claim's own words find nothing in people, the search widens to the compound alone and the page says so. A widened search cannot sneak in a study of another outcome, because a study still has to mention what the claim is about.

## Division of labour

- **Quilee**: the argument and the pitch, the ladder, verifying every evidence row that reaches the page, choosing the live claims for the demo.
- **Houlin**: the six biology steps and the judgement about what is biochemically plausible. Every cell in `evidence/plausibility.json` is filled from a drug label or the papers listed in its row; a correction from him goes straight into that file.
- Agent work: the code, the pages, the tests, and the first draft of every evidence row.

## Open threads

- A ClinicalTrials.gov lookup, so a registered trial with no publication is not read as no evidence. This is the AOD-9604 miss.
- Non-English literature. Semax and Selank are largely Russian-language work and the page flags that, but the auditor does not read those abstracts.
- Non-drug comparisons, spaced retrieval, sleep, exercise, as the honest baseline any molecule should have to beat.
- Psychedelics, which we have not reviewed beyond one aside: the largest placebo-controlled microdosing study (Szigeti 2021) found no significant difference from placebo. Controlled studies with objective learning outcomes are what would settle it.
- Safety, the guide's third question: openFDA adverse-event reports via the starter kit's `pephack/openfda.py`, with its warning that reports do not prove causation.
- Run to run, PubMed's relevance ranking changes which abstracts the reader samples, even when the record counts match, so a fresh run can differ from the page on a card or two. The page holds one reviewed sample; re-reading it after a reader change, rather than searching again, isolates the change.
- Houlin's pull requests #1 (harder-to-fool verdicts, with a 16-claim gold file) and #2 (weigh trials by sample size; keep new trials PubMed has not tagged yet) are open and not merged. Both change how trials are weighed, so merging either means rerunning both claim sets and re-reading every card the page shows. Questions to him are in issue #4.
- Full-text reading with FutureHouse or Edison Scientific's Kosmos. Kosmos runs cost money (about $200 a run); ask Edison for academic credits through MIT, or Sam Rodriques directly, after the hack.
- The learning-rate test itself: minutes or examples to a fixed mastery criterion on something unfamiliar, retention at one week, and transfer to unseen problems. This is what nobody has and what the whole project is pointing at.

## Reproducing the runs

```bash
bun test                                                   # offline
bun src/cli.js "Semax sharpens focus in healthy adults"    # one claim
bun src/cli.js --gold evidence/cognitive-claims.jsonl --out out/cognitive.jsonl
bun scripts/build-site-data.js                             # rebuild the page's data
python3 -m http.server 8799 --bind 127.0.0.1 --directory . # then open site/index.html
```

Scoring against the organisers' set needs their repository cloned, then their scorer:

```bash
bun src/cli.js --gold <their-repo>/data/gold/claims.jsonl \
  --compounds <their-repo>/data/compounds.csv --out out/official.jsonl
python -m pephack.scoring.claims --submission out/official.jsonl --allow-unconfirmed
```

## The card

The project card is https://www.sundai.club/projects/b9113c95-7ff3-4db1-80fc-a03565adddd0, in the Biohacking event's pitch queue. Title "Raise the Baseline" (the field holds 32 characters). One-line description (100 characters): "AI gets smarter every year. Can peptides help our minds keep up? We found where the evidence ends." The card links the code, the site and the slides, and its picture is `site/img/card.png`, the drop chart. Its full description lives on the card and repeats the results above.

## Status

Closed on November 29, 2026, the day of the hack. The one call left is whether to merge Houlin's PRs #1 and #2 (open threads above). Houlin's flexible-name matching (PR #3) is merged, Noopept sits at "studies in people, no clear trial", and the solved structures appear as pictures on the molecule cards and under the biology table. Resume from the open threads above.
