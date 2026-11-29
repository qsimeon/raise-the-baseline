#!/usr/bin/env bun
// Turn the audit runs into the one file the demo page reads.
//   bun scripts/build-site-data.js
import { RUNGS, TIERS, VERDICT_TEXT } from "../src/audit.js";

const root = new URL("..", import.meta.url).pathname;
const read = async p => JSON.parse(await Bun.file(root + p).text());
const lines = async p => (await Bun.file(root + p).text()).split("\n").filter(Boolean).map(JSON.parse);

const STANDING = {
  rct_supported: "supported", contradicted: "failed", human_uncontrolled: "unproven",
  animal_only: "unproven", no_evidence_found: "unproven", not_a_factual_claim: "uncheckable",
};

const slim = card => ({
  id: card.id, compound: card.compound, claim: card.claim, source: card.source,
  verdict: card.verdict, verdictText: VERDICT_TEXT[card.verdict], reason: card.reason,
  rung: card.rung, population: card.population, tier: card.tier ?? "none", standing: STANDING[card.verdict],
  counts: card.counts, caveats: card.caveats, query: card.queries?.human ?? "",
  studies: card.studies.filter(s => s.treatment).slice(0, 4).map(s => ({
    pmid: s.pmid, year: s.year, title: s.title, journal: s.journal,
    design: s.design, population: s.population, direction: s.direction, rung: s.rung })),
});

const cognitive = (await read("out/cognitive-cards.json")).cards.map(slim);

// How the same auditor did on the organisers' own twelve claims.
const goldPath = "/Users/qsimeon/.aki/tmp/pephack/peptide-evidence-hack/data/gold/claims.jsonl";
const gold = (await Bun.file(goldPath).text()).split("\n").filter(Boolean).map(JSON.parse);
const ours = Object.fromEntries((await lines("out/official.jsonl")).map(o => [o.id, o]));
const officialCards = Object.fromEntries((await read("out/official-cards.json")).cards.map(c => [c.id, slim(c)]));
const compare = gold.map(g => ({
  id: g.id, compound: g.compound, claim: g.claim, gold: g.verdict, ours: ours[g.id].verdict,
  agree: ours[g.id].verdict === g.verdict, note: ours[g.id].note,
  goldReason: g.verdict_rationale, studies: officialCards[g.id].studies,
}));

const data = {
  generatedAt: new Date().toISOString(),
  rungs: RUNGS.map(({ id, label, text }) => ({ id, label, text })),
  tiers: TIERS,
  claims: cognitive,
  gold: {
    agree: compare.filter(c => c.agree).length, total: compare.length,
    macroF1: 0.610, baselineMacroF1: 0.067, controlAccuracy: 0.75,
    items: compare,
  },
  plausibility: await read("evidence/plausibility.json"),
};
await Bun.write(root + "site/data.json", JSON.stringify(data, null, 1));
console.log(`site/data.json: ${data.claims.length} claims, gold ${data.gold.agree}/${data.gold.total}`);
