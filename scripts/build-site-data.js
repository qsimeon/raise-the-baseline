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

// "Semaglutide, 31 residues" reads as "Semaglutide" in a caption.
const plainName = n => n?.replace(/, [\d,]+ residues$/, "");

const slim = card => ({
  id: card.id, compound: card.compound, claim: card.claim, source: card.source,
  verdict: card.verdict, verdictText: VERDICT_TEXT[card.verdict], reason: card.reason,
  rung: card.rung, population: card.population, tier: card.tier ?? "none", standing: STANDING[card.verdict],
  counts: card.counts, caveats: card.caveats, query: card.queries?.human ?? "",
  // Every abstract the auditor read, kept ones first, each thrown-out one with its reason.
  studies: [...card.studies]
    .sort((a, b) => Number(b.counted ?? 0) - Number(a.counted ?? 0))
    .map(s => ({
      pmid: s.pmid, year: s.year, title: s.title, journal: s.journal, design: s.design,
      population: s.population, direction: s.direction, rung: s.rung, counted: !!s.counted, why: s.why ?? null })),
});

// Read by hand after review, where the automatic reading of an abstract was wrong or too thin.
// Each entry can replace the reason, rewrite a caveat, set a study's direction, add a study the search missed, or change the verdict.
const BY_HAND = {
  k03: {
    verdict: "human_uncontrolled", tier: "people",
    reason: "One study in people, read by hand: in 2009, patients with mild cognitive disorders after vascular disease or brain injury were treated with Noopept or with piracetam, an older memory drug (PMID 19234797). PubMed lists it as a comparison of two drugs, not a placebo trial, and holds no abstract for it, so it cannot show that Noopept itself helps. Our search found no trial in healthy people.",
    caveat: ["No human study read measured the claimed gain (Learn).", "Read by hand: our search missed the 2009 study because its title says cognitive disorders, not memory, and PubMed holds no abstract for it (PMID 19234797)."],
    add: [{ pmid: "19234797", year: "2009", title: "Comparative studies of Noopept and piracetam in the treatment of patients with mild cognitive disorders in organic brain diseases of vascular and traumatic origin.", journal: "Neurosci Behav Physiol", design: "human study", population: "patients", direction: "unclear", rung: "learn", counted: true, why: null }],
  },
  k08: { reason: "One paper reports two phase 3 trials in 3,808 people with early Alzheimer's disease, evoke and evoke+. Over two years, decline on the clinical dementia rating was no different on semaglutide than on placebo." },
  k09: {
    verdict: "rct_supported",
    reason: "One randomised trial in healthy people matches, read by hand: 49 healthy men, each given one dose and a placebo, made more correct choices after a learned rule flipped. Across everyone the gain fell just short of significance; it was clear in the half with lower working memory. One small trial on one task; a 2004 trial in 38 healthy men, which our search did not reach, found a dose made recall of some words worse.",
    caveat: ["One matching trial states no clear result in its abstract. Read it before trusting this verdict.", "Read by hand: our reader marked the reversal-learning trial unclear; its abstract reports a benefit, and its full text shows it was clear only in people with lower working memory (PMID 33821797). The 2004 trial is PMID 15501488."],
    direction: { "33821797": "positive" },
  },
};
const byHand = c => {
  const h = BY_HAND[c.id]; if (!h) return c;
  const verdict = h.verdict ?? c.verdict;
  return { ...c, verdict, verdictText: VERDICT_TEXT[verdict], standing: STANDING[verdict], byHand: true,
    tier: h.tier ?? c.tier, reason: h.reason ?? c.reason,
    caveats: h.caveat ? c.caveats.map(x => x === h.caveat[0] ? h.caveat[1] : x) : c.caveats,
    studies: [...(h.add ?? []), ...(h.direction ? c.studies.map(s => h.direction[s.pmid] ? { ...s, direction: h.direction[s.pmid] } : s) : c.studies)] };
};

const cognitive = (await read("out/cognitive-cards.json")).cards.map(slim).map(byHand);

// How the same auditor did on the organisers' own twelve claims.
// The organisers' repository, cloned next to this one unless PEPHACK_DIR says otherwise.
const pephack = process.env.PEPHACK_DIR || `${root}../peptide-evidence-hack`;
const goldPath = `${pephack}/data/gold/claims.jsonl`;
const gold = (await Bun.file(goldPath).text()).split("\n").filter(Boolean).map(JSON.parse);
const ours = Object.fromEntries((await lines("out/official.jsonl")).map(o => [o.id, o]));
const officialCards = Object.fromEntries((await read("out/official-cards.json")).cards.map(c => [c.id, slim(c)]));
const compare = gold.map(g => ({
  id: g.id, compound: g.compound, claim: g.claim, gold: g.verdict, ours: ours[g.id].verdict,
  agree: ours[g.id].verdict === g.verdict, note: ours[g.id].note,
  goldReason: g.verdict_rationale, studies: officialCards[g.id].studies,
}));

// The last biology step, Person, is not a judgement: it is the audit's own
// verdict on that compound's claim, so the two halves of the page cannot disagree.
// "not shown" is not "no": animal evidence only means nobody has shown it in people.
const PERSON = { rct_supported: "yes", contradicted: "failed", human_uncontrolled: "unclear", animal_only: "not shown" };
const SCOPE = { alzheimer: "in Alzheimer's" };
function withAuditedPerson(plaus, claims) {
  const rows = plaus.rows.map(row => {
    const claim = claims.find(c => c.compound === row.compound && c.verdict !== "not_a_factual_claim");
    return claim ? { ...row, person: PERSON[claim.verdict] ?? "unknown", personFrom: claim.id,
      personScope: SCOPE[claim.population] ?? (["healthy", "any"].includes(claim.population)
        ? (claim.tier === "patients" ? "in patients" : "") : `in ${claim.population}`) }
      : { ...row, person: "unknown" };
  });
  return { ...plaus, rows };
}

// Every number below comes from the organisers' own scorer, run twice: once on
// the auditor's answers, once on the same searches decided from counts alone.
const scoreOurs = await read("out/score-ours.json");
const scoreCounting = await read("out/score-baseline.json");
const CONTROL_GROUPS = new Set(["approved", "approved_withdrawn", "approved_elsewhere",
  "failed", "investigational", "research_only"]);
const byGroup = {};
for (const g of gold) {
  if (!CONTROL_GROUPS.has(g.status_group)) continue;
  const row = byGroup[g.status_group] ??= { right: 0, total: 0 };
  row.total++;
  if (ours[g.id].verdict === g.verdict) row.right++;
}
const controls = {
  right: Object.values(byGroup).reduce((n, r) => n + r.right, 0),
  total: Object.values(byGroup).reduce((n, r) => n + r.total, 0),
  byGroup,
};

const data = {
  generatedAt: (await read("out/cognitive-cards.json")).ranAt ?? new Date().toISOString(),
  rungs: RUNGS.map(({ id, label, text }) => ({ id, label, text })),
  tiers: TIERS,
  claims: cognitive,
  gold: {
    agree: compare.filter(c => c.agree).length, total: compare.length,
    accuracy: scoreOurs.accuracy,
    macroF1: scoreOurs.macro_f1,
    countingMacroF1: scoreCounting.macro_f1,
    constantMacroF1: scoreOurs.majority_baseline.macro_f1,
    constantAnswer: scoreOurs.majority_baseline.always_answers,
    controls,
    items: compare,
  },
  plausibility: withAuditedPerson(await read("evidence/plausibility.json"), cognitive),
  // Houlin's Protein Data Bank lookups; the full cards are on site/structure.html.
  // fold: a still from the 3D page, molecule in red and what it binds in blue (site/img/fold/).
  structures: await Promise.all((await read("evidence/structures.json")).rows.map(async ({ compound, standing, pdb, method, resolution, chains }) =>
    ({ compound, standing, pdb, method, resolution, molName: plainName(chains?.molName), partnerName: plainName(chains?.partnerName), fold: !!pdb && await Bun.file(`${root}site/img/fold/${pdb}.png`).exists() }))),
};
await Bun.write(root + "site/data.json", JSON.stringify(data, null, 1));
console.log(`site/data.json: ${data.claims.length} claims, gold ${data.gold.agree}/${data.gold.total}`);
