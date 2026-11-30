import { test, expect } from "bun:test";
import { parsePubmedXml, describeStudy, parseClaim, buildQueries, decideVerdict, caveats,
  auditClaim, parseCsv, compoundsFromCsv, rungOf, pubmedClient, isTreatment, relevantStudies, evidenceTier,
  readDirection, mentionsOutcome, whyNotCounted, matchesName, findCompound, findCompounds } from "../src/audit.js";

const root = new URL("..", import.meta.url).pathname;
const compounds = compoundsFromCsv(await Bun.file(`${root}evidence/compounds.csv`).text());
const records = parsePubmedXml(await Bun.file(`${root}test/fixtures/pubmed-sample.xml`).text());
const find = name => compounds.find(c => c.name === name);
const treatedBy = { "15288712": "Intranasal insulin", "41865758": "Semaglutide", "18160631": "Orexin-A" };
const byId = Object.fromEntries(records.map(r => [r.pmid, describeStudy(r, find(treatedBy[r.pmid]))]));

test("reads three real PubMed records", () => {
  expect(records.map(r => r.pmid).sort()).toEqual(["15288712", "18160631", "41865758"]);
});

test("intranasal insulin 2004: healthy-adult trial, positive, reaches Learn", () => {
  const s = byId["15288712"];
  expect([s.design, s.population, s.direction, s.rung]).toEqual(["randomised trial", "healthy people", "positive", "learn"]);
});

test("semaglutide evoke trials: patients, no effect", () => {
  const s = byId["41865758"];
  expect(s.population).toBe("patients");
  expect(s.direction).toBe("no effect");
});

test("the compound in each fixture study is the treatment", () => {
  expect(Object.values(byId).map(s => s.treatment)).toEqual([true, true, true]);
});

test("a compound only measured, or a drug that blocks its receptor, is not the treatment", () => {
  const klotho = find("Klotho"), orexin = find("Orexin-A");
  expect(isTreatment("Alcohol consumption and S-Klotho plasma levels in sedentary healthy adults", klotho)).toBe(false);
  expect(isTreatment("Serum klotho predicts memory in older adults", klotho)).toBe(false);
  expect(isTreatment("Longevity factor klotho enhances cognition in aged nonhuman primates", klotho)).toBe(true);
  expect(isTreatment("Orexin-A receptor antagonists for insomnia", orexin)).toBe(false);
  expect(isTreatment("Herb extract slows aging of stem cells via klotho", klotho)).toBe(false);
  expect(isTreatment("Semaglutide ameliorates disease and restores oxytocin in mice", find("Oxytocin"))).toBe(false);
  expect(isTreatment("Intranasal insulin improves memory in humans", find("Intranasal insulin"))).toBe(true);
});

test("orexin-A in sleep-deprived monkeys counts as animal evidence", () => {
  expect(byId["18160631"].population).toBe("animals");
});

test("finds the compound and the claimed rung", () => {
  const p = parseClaim("Semax sharpens focus and speeds up learning", compounds);
  expect(p.compound.name).toBe("Semax");
  expect(p.rung).toBe("learn");
  expect(parseClaim("Orexin keeps you awake without fatigue", compounds).rung).toBe("alert");
  expect(rungOf("makes you a creative genius")).toBe("transfer");
});

test("a claim about healthy people searches only healthy people", () => {
  const q = buildQueries(parseClaim("Semax improves cognition in healthy adults", compounds));
  expect(q.human).toContain("healthy volunteers");
  expect(q.humanAnyPopulation).not.toContain("healthy");
});

test("vague claims are not checkable", () => {
  const p = parseClaim("BPC-157 supports gut health and overall recovery", compounds);
  expect(decideVerdict(p, {}, []).verdict).toBe("not_a_factual_claim");
});

test("trials only in patients do not support a claim about healthy people", () => {
  const p = parseClaim("Semaglutide improves memory in healthy adults", compounds);
  const v = decideVerdict(p, { humanRct: 3, human: 0, animal: 4 }, [byId["41865758"]]);
  expect(v.verdict).not.toBe("rct_supported");
});

test("a claim about a condition is searched in that condition", () => {
  const p = parseClaim("Semaglutide slows memory decline in Alzheimer's disease", compounds);
  expect(p.population).toBe("alzheimer");
  expect(buildQueries(p).humanRct).toContain("alzheimer*[tiab]");
});

test("reviews do not count as human evidence", () => {
  const q = buildQueries(parseClaim("Dihexa improves memory", compounds));
  expect(q.human).toContain("NOT (review[pt]");
});

test("one positive trial does not outvote two null trials", () => {
  const p = parseClaim("Semaglutide slows memory decline in Alzheimer's disease", compounds);
  const pos = { ...byId["41865758"], direction: "positive" };
  const v = decideVerdict(p, { humanRct: 3, human: 3, animal: 0 }, [pos, byId["41865758"], byId["41865758"]]);
  expect(v.verdict).toBe("contradicted");
});

test("a trial that measured a lower rung than claimed does not support it", () => {
  const p = parseClaim("Intranasal insulin gives lasting long-term retention of what you learn", compounds);
  expect(p.rung).toBe("keep");
  expect(decideVerdict(p, { humanRct: 1, human: 1, animal: 2 }, [byId["15288712"]]).verdict).toBe("animal_only");
});

test("a trial that found no effect contradicts the claim", () => {
  const p = parseClaim("Semaglutide slows memory decline in Alzheimer's disease", compounds);
  expect(decideVerdict(p, { humanRct: 1, human: 1, animal: 0 }, [byId["41865758"]]).verdict).toBe("contradicted");
});

test("a healthy-adult trial with a benefit supports the claim", () => {
  const p = parseClaim("Intranasal insulin improves memory in healthy adults", compounds);
  expect(decideVerdict(p, { humanRct: 1, human: 1, animal: 0 }, [byId["15288712"]]).verdict).toBe("rct_supported");
});

test("caveat when human studies stop below the claimed rung", () => {
  const p = parseClaim("Intranasal insulin gives lasting long-term gains", compounds);
  expect(caveats(p, { humanAnyPopulation: 1, human: 1, all: 1, russian: 0 }, [byId["15288712"]]).join(" ")).toContain("Learn");
});

test("auditClaim runs end to end against a stub client", async () => {
  const xml = await Bun.file(`${root}test/fixtures/pubmed-sample.xml`).text();
  const client = {
    search: async term => term.includes("randomized") ? { count: 1, ids: ["15288712"] } : { count: 5, ids: ["15288712"] },
    fetch: async ids => parsePubmedXml(xml).filter(r => ids.includes(r.pmid)),
  };
  const card = await auditClaim("Intranasal insulin improves memory in healthy adults", { compounds, client });
  expect(card.verdict).toBe("rct_supported");
  expect(card.studies[0].pmid).toBe("15288712");
});

test("CSV parser keeps quoted commas and doubled quotes", () => {
  const rows = parseCsv('a,b\n"x, y","say ""hi"""\n');
  expect(rows).toEqual([{ a: "x, y", b: 'say "hi"' }]);
});

test("PubMed client waits and retries after a 429", async () => {
  let calls = 0;
  const fake = async () => (++calls < 2 ? { ok: false, status: 429 }
    : { ok: true, json: async () => ({ esearchresult: { count: "7", idlist: ["1"] } }) });
  const r = await pubmedClient(fake, 0).search("semax");
  expect([calls, r.count]).toEqual([2, 7]);
});

test("a follow-up visit is not evidence that a gain lasted after stopping", () => {
  expect(rungOf("patients were seen at follow-up and recall improved", "study")).toBe("learn");
  expect(rungOf("recall was retained after the end of treatment", "study")).toBe("keep");
});

test("a disease claim also searches clinical rating words", () => {
  const p = parseClaim("Semaglutide slows memory decline in Alzheimer's disease", compounds);
  expect(p.terms).toContain("dementia rating");
});

test("an even split between trials is reported as disagreement", () => {
  const p = parseClaim("Semaglutide slows memory decline in Alzheimer's disease", compounds);
  const pos = { ...byId["41865758"], direction: "positive" };
  const v = decideVerdict(p, { humanRct: 2, human: 2, animal: 0 }, [pos, byId["41865758"]]);
  expect([v.verdict, v.mixed]).toEqual(["contradicted", true]);
});

test("a safety claim searches the words papers use for harm", () => {
  const p = parseClaim("Melanotan II has caused harm in people who used it", compounds.concat([{ name: "Melanotan II", aliases: [], query: "melanotan" }]));
  expect(p.terms).toContain("adverse");
  expect(p.terms).toContain("case report");
});

test("when outcome words find nothing in people, the search widens to the compound", async () => {
  const terms = [];
  const client = {
    search: async (term, want) => {
      terms.push(term);
      const narrow = term.includes("[tiab] OR");
      if (term.includes("humans[mh]") && narrow) return { count: 0, ids: [] };
      if (term.includes("humans[mh]")) return { count: 3, ids: want ? ["15288712"] : [] };
      return { count: 1, ids: [] };
    },
    fetch: async () => parsePubmedXml(await Bun.file(`${root}test/fixtures/pubmed-sample.xml`).text()).filter(r => r.pmid === "15288712"),
  };
  const card = await auditClaim("Intranasal insulin makes you a faster learner in healthy adults", { compounds, client });
  expect(card.widened).toBe(true);
  expect(card.caveats[0]).toContain("widened");
  expect(card.verdict).toBe("rct_supported");
});

test("a study of the same compound on another outcome does not count", () => {
  const p = parseClaim("BPC-157 heals torn tendons in humans",
    compounds.concat([{ name: "BPC-157", aliases: [], query: "BPC-157" }]));
  const study = text => ({ ...byId["15288712"], treatment: true, text, outcomeText: text, rung: null });
  const tendon = study("bpc-157 tendon healing in volunteers");
  const gut = study("bpc-157 for ulcerative colitis");
  expect(relevantStudies(p, [gut])).toHaveLength(0);
  expect(relevantStudies(p, [tendon])).toHaveLength(1);
});

test("human cells in a dish, or a study tagged both human and animal, are not evidence in people", () => {
  const dish = { pmid: "21030672", title: "BPC 157 on tendon healing involves tendon outgrowth", abstract: "cultured fibroblasts from human tendon explants", year: "2011", journal: "J", language: "eng", pubTypes: ["Journal Article"], mesh: ["Animals", "Cells, Cultured", "Fibroblasts", "Humans", "Rats"] };
  const s = describeStudy(dish, { name: "BPC-157", aliases: [], query: "x" });
  expect([s.population, s.inVitro]).toEqual(["animals", true]);
});

test("a study tagged with a cell line is lab work, even when it is tagged Humans", () => {
  const lab = { pmid: "30191288", title: "Engineering recombinant Lactococcus lactis as a delivery vehicle for BPC-157 peptide with antioxidant activities.", abstract: "we used lactococcus lactis as a vector to deliver bpc-157.", year: "2018", journal: "J", language: "eng", pubTypes: ["Journal Article"], mesh: ["Cell Line", "Fibroblasts", "Humans", "Lactococcus lactis"] };
  const s = describeStudy(lab, { name: "BPC-157", aliases: [], query: "x" });
  expect([s.population, s.inVitro]).toEqual(["animals", true]);
});

test("the evidence tier matches the verdict's own studies", () => {
  const p = parseClaim("Intranasal insulin improves memory in healthy adults", compounds);
  expect(evidenceTier(p, { animal: 3 }, [byId["15288712"]])).toBe("healthy");
  const q = parseClaim("Semax improves memory in healthy adults", compounds);
  expect(evidenceTier(q, { animal: 21 }, [])).toBe("animals");
});

// --- Round two: what the adversarial review broke -------------------------

test("a claim phrased as a denial is refused, not answered", async () => {
  const parsed = parseClaim("Intranasal insulin does not improve memory in healthy adults.", compounds);
  expect(parsed.denied).toBe(true);
  const card = await auditClaim("Intranasal insulin does not improve memory in healthy adults.",
    { compounds, client: { search: () => { throw new Error("must not search"); }, fetch: () => [] } });
  expect(card.verdict).toBe("not_a_factual_claim");
  expect(card.verdictText).toBe("Not scoreable as written");
});

test("a claim naming two compounds is refused, and a longer name is not two compounds", () => {
  const two = parseClaim("Semax and Selank improve memory in healthy adults.", compounds);
  expect([two.compound.name, ...two.extraCompounds].sort()).toEqual(["Selank", "Semax"]);
  expect(decideVerdict(two, {}, []).verdict).toBe("not_a_factual_claim");
  const one = parseClaim("Intranasal insulin improves memory in healthy adults.", compounds);
  expect(one.compound.name).toBe("Intranasal insulin");
  expect(one.extraCompounds).toEqual([]);
});

test("a win on another outcome is not a win on the claimed one", () => {
  const abstract = "Participants received the spray for eight weeks. Delayed recall of word lists did not improve "
    + "compared with placebo. Mood significantly improved over the same period.";
  const rec = { pmid: "1", title: "Trial", abstract, year: "2020", journal: "J", language: "eng",
    pubTypes: ["Randomized Controlled Trial"], mesh: ["Humans", "Healthy Volunteers"] };
  const parsed = parseClaim("Semax improves memory in healthy adults.", compounds);
  expect(describeStudy(rec, find("Semax"), parsed).direction).toBe("no effect");
  expect(describeStudy(rec, find("Semax"), null).direction).toBe("mixed");
});

test("a result in the wrong direction is not support", () => {
  const rec = { pmid: "2", title: "Trial", abstract: "Thirty adults were randomised. Delayed recall significantly decreased "
    + "in the treated group. Memory worsened at eight weeks.", year: "2020", journal: "J", language: "eng",
    pubTypes: ["Randomized Controlled Trial"], mesh: ["Humans", "Healthy Volunteers"] };
  const parsed = parseClaim("Semax improves memory in healthy adults.", compounds);
  const study = { ...describeStudy(rec, find("Semax"), parsed), treatment: true, counted: true };
  expect(study.direction).toBe("worse");
  expect(decideVerdict(parsed, { animal: 0 }, [study]).verdict).toBe("contradicted");
});

test("a mixed trial alone does not support the claim", () => {
  const parsed = parseClaim("Semax improves memory in healthy adults.", compounds);
  const study = { pmid: "3", title: "Trial", design: "randomised trial", population: "healthy people",
    direction: "mixed", rung: "learn", treatment: true, text: "memory recall learning" };
  expect(decideVerdict(parsed, { animal: 4 }, [study]).verdict).toBe("human_uncontrolled");
});

test("a gene-association study is not a study of giving the compound", () => {
  const klotho = find("Klotho");
  expect(isTreatment("The longevity gene Klotho is differentially associated with cognition in subtypes of schizophrenia", klotho)).toBe(false);
  expect(isTreatment("Klotho allele status is not associated with cognitive decline", klotho)).toBe(false);
});

test("a trial in a patient group is not a trial in healthy people", () => {
  const rec = { pmid: "4", title: "Intranasal insulin for improving cognitive function in multiple sclerosis.",
    abstract: "Randomised participants and healthy controls completed memory testing. Recall improved.",
    year: "2025", journal: "J", language: "eng", pubTypes: ["Randomized Controlled Trial"], mesh: ["Humans"] };
  expect(describeStudy(rec, find("Intranasal insulin")).population).toBe("patients");
});

test("a verdict carried by a single trial says so", () => {
  const parsed = parseClaim("Oxytocin improves learning in healthy adults.", compounds);
  const study = { pmid: "36739422", title: "Oxytocin vs. placebo on intrusive memory consolidation",
    design: "randomised trial", population: "healthy people", direction: "no effect", rung: "learn",
    treatment: true, readOnClaimedOutcome: true, text: "memory recall learning" };
  const notes = caveats(parsed, { all: 1, human: 1, humanAnyPopulation: 1, russian: 0, animal: 0 }, [study]);
  expect(notes.some(n => n.includes("One trial carries this verdict: PMID 36739422"))).toBe(true);
});

test("generalised anxiety is not evidence of transfer", () => {
  expect(rungOf("patients with generalized anxiety disorder improved", "study")).not.toBe("transfer");
  expect(rungOf("the gain generalized to untrained tasks", "study")).toBe("transfer");
});

test("a trial that reports an improvement in the claimed outcome reads as positive", () => {
  const claim = parseClaim("Tirzepatide lowers HbA1c in type 2 diabetes.", compounds, "Tirzepatide");
  expect(claim.population).toBe("diabetes");
  const abstract = "Patients were randomised to tirzepatide or placebo for 40 weeks. Groups did not differ at baseline. "
    + "The addition of tirzepatide resulted in statistically significant improvements in glycemic control. "
    + "Reductions in HbA1c were greater with tirzepatide than with placebo.";
  const rec = { pmid: "5", title: "Effect of tirzepatide vs placebo in type 2 diabetes", abstract, year: "2022",
    journal: "JAMA", language: "eng", pubTypes: ["Randomized Controlled Trial"], mesh: ["Humans"] };
  expect(describeStudy(rec, { name: "Tirzepatide", aliases: [] }, claim).direction).toBe("positive");
});

const trialRec = (pmid, title, abstract) => ({ pmid, title, abstract, year: "2020", journal: "J", language: "eng",
  pubTypes: ["Randomized Controlled Trial"], mesh: ["Humans", "Healthy Volunteers"] });

test("a denial with a curly apostrophe or 'has no' is still a denial", () => {
  expect(parseClaim("Intranasal insulin doesn\u2019t improve memory.", compounds).denied).toBe(true);
  expect(parseClaim("Semax has no benefit for memory.", compounds).denied).toBe(true);
  expect(parseClaim("Semax improves memory in healthy adults.", compounds).denied).toBe(false);
});

test("'was not improved' is a null, not a win", () => {
  expect(readDirection("memory was not improved by treatment.")).toBe("no effect");
  expect(readDirection("recall was not significantly improved compared with placebo.")).toBe("no effect");
  expect(readDirection("recall improved compared with placebo.")).toBe("positive");
});

test("a smaller score is good news only for what the claim wants less of", () => {
  const improve = parseClaim("Cerebrolysin improves cognition in Alzheimer's disease.", compounds, "Cerebrolysin");
  const worse = trialRec("6", "Cerebrolysin in Alzheimer's disease",
    "Patients were randomised. Cognition was reduced in the cerebrolysin group compared with placebo.");
  expect(describeStudy(worse, find("Cerebrolysin"), improve).direction).not.toBe("positive");
  const slow = parseClaim("Semaglutide slows memory decline in Alzheimer's disease.", compounds, "Semaglutide");
  const slowed = trialRec("7", "Semaglutide in Alzheimer's disease",
    "Patients were randomised. Semaglutide reduced the rate of memory decline compared with placebo.");
  expect(describeStudy(slowed, find("Semaglutide"), slow).direction).toBe("positive");
  const lowered = trialRec("8", "Semaglutide in Alzheimer's disease",
    "Patients were randomised. Semaglutide reduced memory scores compared with placebo.");
  expect(describeStudy(lowered, find("Semaglutide"), slow).direction).not.toBe("positive");
});

test("an outcome named only in the background sentence does not count", () => {
  const parsed = parseClaim("Intranasal insulin improves memory in healthy adults.", compounds);
  const taste = describeStudy(trialRec("27883233", "Intranasal Insulin Boosts Gustatory Sensitivity.",
    "Intranasal insulin is known for enhancing memory. We tested taste. Healthy men were randomised. "
    + "Gustatory sensitivity improved significantly after insulin."), find("Intranasal insulin"), parsed);
  expect(mentionsOutcome(parsed, taste)).toBe(false);
  const recall = describeStudy(trialRec("15288712", "Intranasal insulin improves memory in humans.",
    "Insulin acts in the brain. Adults were randomised. Delayed recall improved."), find("Intranasal insulin"), parsed);
  expect(mentionsOutcome(parsed, recall)).toBe(true);
});

test("intrusive memories after a trauma film are a symptom, not learning", () => {
  const parsed = parseClaim("Oxytocin nasal spray improves learning in healthy adults.", compounds);
  const trauma = describeStudy(trialRec("36739422", "Oxytocin vs. placebo effects on intrusive memory consolidation",
    "Oxytocin can increase intrusive memories. Healthy women were randomised. "
    + "We found no significant effect of oxytocin on the formation of intrusive memories."), find("Oxytocin"), parsed);
  expect(relevantStudies(parsed, [trauma])).toHaveLength(0);
});

test("an unknown compound says so instead of 'no study found'", () => {
  const d = decideVerdict(parseClaim("Zorblax improves memory.", compounds), {}, []);
  expect(d.verdict).toBe("no_evidence_found");
  expect(d.verdictText).toBe("No known compound in the claim");
});

test("the count-only baseline refuses what the auditor refuses", async () => {
  const stub = { search: async () => ({ count: 3, ids: [] }), fetch: async () => [] };
  const vague = await auditClaim("BPC-157 supports gut health and overall recovery.", { compounds, compoundName: "BPC-157", client: stub, countOnly: true });
  expect(vague.verdict).toBe("not_a_factual_claim");
  const counted = await auditClaim("Semax improves memory in healthy adults.", { compounds, client: stub, countOnly: true });
  expect(counted.verdict).toBe("rct_supported");
});

test("every study the auditor throws out comes with a reason", () => {
  const parsed = parseClaim("Intranasal insulin improves memory in healthy adults.", compounds);
  const base = { design: "randomised trial", population: "healthy people", treatment: true, rung: "learn",
    text: "recall memory", outcomeText: "recall memory" };
  expect(whyNotCounted(parsed, base)).toBe(null);
  expect(whyNotCounted(parsed, { ...base, population: "patients" })).toContain("healthy people");
  expect(whyNotCounted(parsed, { ...base, population: "animals" })).toContain("animals");
  expect(whyNotCounted(parsed, { ...base, treatment: false, title: "Serum intranasal insulin levels" })).toContain("not given");
  expect(whyNotCounted(parsed, { ...base, treatment: false, title: "Sleep and memory" })).toContain("does not name");
  expect(whyNotCounted(parsed, { ...base, rung: "alert" })).toContain("below the claimed Learn");
  expect(whyNotCounted(parsed, { ...base, outcomeText: "taste sensitivity" })).toBe("measured a different outcome");
});

test("a study in 'healthy, normal-weight subjects' is in healthy people", () => {
  const rec = { ...trialRec("18230654", "Differential sensitivity of men and women to memory-improving effects of intranasal insulin",
    "Insulin acts on memory. A total of 32 healthy, normal-weight subjects were given insulin or vehicle. Memory improved in women."),
    pubTypes: ["Journal Article"], mesh: ["Humans"] };
  expect(describeStudy(rec, find("Intranasal insulin")).population).toBe("healthy people");
});

test("a paper whose title omits the compound still counts when the abstract gives it against placebo", () => {
  const parsed = parseClaim("Intranasal insulin improves memory in healthy adults.", compounds);
  const rec = trialRec("26448203", "Central Nervous Insulin Signaling in Sleep-Associated Memory Formation",
    "Sleep helps memory. Healthy participants learned word pairs before intranasal insulin (160 IU) or placebo administration. "
    + "Insulin impaired the acquisition of new contents on the next day, whereas retrieval of original memories was unchanged.");
  const s = describeStudy(rec, find("Intranasal insulin"), parsed);
  expect(s.treatment).toBe(true);
  expect(whyNotCounted(parsed, s)).toBeNull();
});

test("a brain scan with no task measures Signal, and a trial design paper has no results", () => {
  const parsed = parseClaim("Intranasal insulin improves memory in healthy adults.", compounds);
  const scan = describeStudy(trialRec("33026175", "Intranasal insulin administration decreases cerebral blood flow: an imaging study",
    "Insulin reaches the brain. Healthy men received insulin. Changes were seen in regions involved in memory and reward."), find("Intranasal insulin"), parsed);
  expect(scan.rung).toBe("signal");
  expect(whyNotCounted(parsed, scan)).toMatch(/below the claimed Learn/);
  const slow = parseClaim("Semaglutide slows memory decline in Alzheimer's disease.", compounds);
  const plan = describeStudy({ ...trialRec("39780249", "evoke and evoke+: design of two phase 3 studies of semaglutide in Alzheimer's disease",
    "These trials will test whether semaglutide slows cognitive decline."), mesh: ["Humans"] }, find("Semaglutide"), slow);
  expect(whyNotCounted(slow, plan)).toMatch(/no results/);
});

test("learned fear does not count for a claim about everyday learning", () => {
  const parsed = parseClaim("Oxytocin nasal spray improves learning in healthy adults.", compounds);
  const fear = describeStudy(trialRec("40073548", "The complex role of oxytocin in fear acquisition and generalization.",
    "Fear learning matters. Healthy men received oxytocin or placebo. Oxytocin enhanced fear learning and generalization."), find("Oxytocin"), parsed);
  expect(whyNotCounted(parsed, fear)).toMatch(/learned fear/);
});

test("the label for human_uncontrolled does not claim there was no control group", async () => {
  // It also covers randomised trials whose result was unclear, such as the oxytocin card.
  const { VERDICT_TEXT } = await import("../src/audit.js");
  expect(VERDICT_TEXT.human_uncontrolled).not.toMatch(/without a control group/i);
  expect(VERDICT_TEXT.human_uncontrolled).toMatch(/no clear trial/);
});

// --- How people actually spell these names --------------------------------
// Literal substring matching found only the spelling we happened to list, so a
// claim about "BPC 157" named no compound and nothing was searched at all.
const spellings = [
  ["BPC-157", "BPC-157"], ["BPC 157", "BPC-157"], ["BPC157", "BPC-157"],
  ["bpc\u2011157", "BPC-157"],            // non-breaking hyphen, as pasted off a web page
  ["Orexin-A", "Orexin-A"], ["Orexin A", "Orexin-A"], ["orexin a", "Orexin-A"],
  ["hypocretin-1", "Orexin-A"], ["hypocretin 1", "Orexin-A"],
  ["PF4", "PF4"], ["PF-4", "PF4"], ["PF 4", "PF4"], ["CXCL4", "PF4"], ["CXCL-4", "PF4"],
  ["GVS-111", "Noopept"], ["GVS 111", "Noopept"],
  ["TAK-861", "Oveporexton"], ["TAK 861", "Oveporexton"],
  ["intranasal insulin", "Intranasal insulin"], ["intranasal-insulin", "Intranasal insulin"],
  ["SEMAX", "Semax"],
];

for (const [written, expected] of spellings) {
  test(`"${written}" names ${expected}`, () => {
    expect(findCompound(`${written} improves memory in healthy adults`, compounds)?.name).toBe(expected);
  });
}

test("a compound that is not on the list still matches nothing", () => {
  expect(findCompound("TB-500 heals tendons", compounds)).toBeNull();
  expect(findCompound("Creatine improves working memory", compounds)).toBeNull();
});

test("a longer number is not the same compound", () => {
  expect(findCompound("bpc-1570 heals tendons", compounds)).toBeNull();
});

test("a name glued to a longer word is not a match", () => {
  expect(findCompound("abpc-157 heals tendons", compounds)).toBeNull();
  expect(matchesName("semaxolol improves memory", "semax")).toBe(false);
});

test("separators are interchangeable, not required", () => {
  expect(matchesName("bpc 157", "bpc-157")).toBe(true);
  expect(matchesName("bpc157", "bpc-157")).toBe(true);
  expect(matchesName("bpc-157", "bpc157")).toBe(true);
});

test("a name under three characters is ignored", () => {
  expect(matchesName("pf 4 and cognition", "pf")).toBe(false);
});

test("two compounds are still both found when both are named", () => {
  const found = findCompounds("semax and selank improve memory", compounds).map(c => c.name);
  expect(found).toContain("Semax");
  expect(found).toContain("Selank");
});

test("the longer name wins when one contains the other", () => {
  expect(findCompound("intranasal insulin improves memory", compounds).name).toBe("Intranasal insulin");
});

test("isTreatment reads whichever spelling the title used", () => {
  expect(isTreatment("Effect of BPC 157 administration on tendon healing", find("BPC-157"))).toBe(true);
  expect(isTreatment("Serum PF 4 levels are associated with cognition", find("PF4"))).toBe(false);
});

test("an outcome word matches its own inflections, not a longer word that starts the same", () => {
  const heal = { terms: ["heals", "tendons"] };
  expect(mentionsOutcome(heal, { outcomeText: "infusion was tolerated in 2 healthy adults." })).toBe(false);
  expect(mentionsOutcome(heal, { outcomeText: "the torn tendon healed within six weeks." })).toBe(true);
  expect(mentionsOutcome({ terms: ["cognitive"] }, { outcomeText: "neurocognitive scores improved." })).toBe(true);
  expect(mentionsOutcome({ terms: ["learning"] }, { outcomeText: "participants learned the list faster." })).toBe(true);
});

test("a trial of trauma or aversive memories is set aside for a claim about learning", () => {
  const p = parseClaim("Oxytocin improves learning in healthy adults", compounds);
  const trial = title => ({ title, population: "healthy people", design: "randomised trial", treatment: true, rung: "learn", outcomeText: title.toLowerCase(), text: title.toLowerCase() });
  for (const t of ["Intranasal oxytocin administration impacts the acquisition and consolidation of trauma-associated memories.",
    "Effects of intranasal oxytocin on fear, pain and aversive memory."])
    expect(whyNotCounted(p, trial(t))).toBe("measured learned fear, a model for anxiety, not the claimed gain");
});
