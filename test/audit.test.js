import { test, expect } from "bun:test";
import { parsePubmedXml, describeStudy, parseClaim, buildQueries, decideVerdict, caveats,
  auditClaim, parseCsv, compoundsFromCsv, rungOf, pubmedClient, isTreatment, relevantStudies, evidenceTier,
  sampleSize, studyWeight, conclusionText } from "../src/audit.js";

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
  const tendon = { ...byId["15288712"], treatment: true, text: "bpc-157 tendon healing in volunteers", rung: null };
  const gut = { ...byId["15288712"], treatment: true, text: "bpc-157 for ulcerative colitis", rung: null };
  expect(relevantStudies(p, [gut])).toHaveLength(0);
  expect(relevantStudies(p, [tendon])).toHaveLength(1);
});

test("human cells in a dish, or a study tagged both human and animal, are not evidence in people", () => {
  const dish = { pmid: "21030672", title: "BPC 157 on tendon healing involves tendon outgrowth", abstract: "cultured fibroblasts from human tendon explants", year: "2011", journal: "J", language: "eng", pubTypes: ["Journal Article"], mesh: ["Animals", "Cells, Cultured", "Fibroblasts", "Humans", "Rats"] };
  const s = describeStudy(dish, { name: "BPC-157", aliases: [], query: "x" });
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

// --- A trial PubMed has not indexed yet ------------------------------------
// MeSH arrives months after publication. Requiring the Humans tag outright made a
// just-published human trial read as an animal study, and relevantStudies drops
// those, so the newest trial on a question was invisible.
const unindexedTrial = {
  pmid: "9001", title: "Effect of semax on verbal memory in healthy adults: a randomised trial",
  journal: "J Test", language: "eng", year: "2026", mesh: [], sections: [],
  pubTypes: ["Randomized Controlled Trial"],
  abstract: "We randomly assigned 60 healthy participants to semax administration or placebo. Verbal memory significantly improved.",
};

test("a human trial with no MeSH terms yet is not read as an animal study", () => {
  const s = describeStudy(unindexedTrial, find("Semax"),
    { rung: "learn", terms: ["memory", "learning", "recall"], population: "healthy" });
  expect(s.population).toBe("healthy people");
  expect(s.design).toBe("randomised trial");
});

test("and it survives relevantStudies instead of being discarded", () => {
  const parsed = { rung: "learn", terms: ["memory", "learning", "recall"], population: "healthy", compound: find("Semax") };
  const s = describeStudy(unindexedTrial, find("Semax"), parsed);
  expect(relevantStudies(parsed, [s])).toHaveLength(1);
});

test("an unindexed animal study is still not human", () => {
  const rec = { ...unindexedTrial, title: "Effect of semax on memory in rats",
    abstract: "Rats received semax administration. Maze learning improved." };
  expect(describeStudy(rec, find("Semax"), null).population).toBe("animals");
});

// --- Size, not headcount ---------------------------------------------------
// Counting trials lets a majority of small studies outvote one large one. These
// are the cases where counting and weighing disagree.
const parsedPerform = { vague: false, compound: { name: "X" }, population: "any", rung: "perform", terms: ["cognition"] };
const countsFor = n => ({ humanRct: n, human: n, humanAnyPopulation: n, animal: 0, all: n, russian: 0 });
const aTrial = o => ({ design: "randomised trial", population: "patients", treatment: true, inVitro: false,
  rung: "perform", text: "cognition cognitive", readOnClaimedOutcome: true, postHoc: false, meta: false, ...o });

test("two small positives do not outvote one large null", () => {
  const d = decideVerdict(parsedPerform, countsFor(3), [
    aTrial({ direction: "positive", n: 30 }),
    aTrial({ direction: "positive", n: 30 }),
    aTrial({ direction: "no effect", n: 900 }),
  ]);
  expect(d.verdict).toBe("contradicted");
});

test("one large positive is not overturned by two tiny nulls", () => {
  const d = decideVerdict(parsedPerform, countsFor(3), [
    aTrial({ direction: "positive", n: 500 }),
    aTrial({ direction: "no effect", n: 15 }),
    aTrial({ direction: "no effect", n: 12 }),
  ]);
  expect(d.verdict).toBe("rct_supported");
});

test("a post-hoc finding weighs less than the same trial planned", () => {
  expect(studyWeight({ n: 200, postHoc: true })).toBeLessThan(studyWeight({ n: 200 }));
});

test("a meta-analysis weighs more than one trial of the same size", () => {
  expect(studyWeight({ n: 200, meta: true })).toBeGreaterThan(studyWeight({ n: 200 }));
});

test("trials of equal weight still read as a disagreement", () => {
  const d = decideVerdict(parsedPerform, countsFor(2), [
    aTrial({ direction: "positive", n: 100 }),
    aTrial({ direction: "no effect", n: 100 }),
  ]);
  expect(d.verdict).toBe("contradicted");
});

// --- Sample size -----------------------------------------------------------
test("prefers the number randomised over the number screened", () => {
  expect(sampleSize(records.find(r => r.pmid === "41865758").abstract)).toBe(3808);
});

test("finds a count through an intervening adjective", () => {
  expect(sampleSize("mood in 38 healthy subjects (24 males)")).toBe(38);
});

test("returns null when no size is stated", () => {
  expect(sampleSize("We studied memory in volunteers.")).toBeNull();
});

// --- The labelled conclusion ----------------------------------------------
test("keeps the labelled sections of a structured abstract", () => {
  const labels = records.find(r => r.pmid === "41865758").sections.map(s => s.label);
  expect(labels).toContain("INTERPRETATION");
});

test("conclusionText returns the labelled conclusion, and nothing when unlabelled", () => {
  expect(conclusionText(records.find(r => r.pmid === "41865758"))).toStartWith("Oral semaglutide was not efficacious");
  expect(conclusionText(records.find(r => r.pmid === "15288712"))).toBe("");
});

test("a conclusion is read even when a long findings section pushes it out of the back half", () => {
  const filler = "Baseline characteristics were balanced across groups. ".repeat(12);
  const rec = { pmid: "9002", title: "Effect of a peptide on memory in patients", journal: "J", language: "eng",
    year: "2026", mesh: ["Humans"], pubTypes: ["Randomized Controlled Trial"],
    abstract: `We randomly assigned 400 patients. ${filler} Memory scores did not differ between groups.`,
    sections: [{ label: "METHODS", text: "We randomly assigned 400 patients." },
      { label: "FINDINGS", text: filler },
      { label: "INTERPRETATION", text: "Memory scores did not differ between groups." }] };
  const s = describeStudy(rec, { name: "Peptide", aliases: [] }, { rung: "learn", terms: ["memory"], population: "any" });
  expect(s.readFromConclusion).toBe(true);
  expect(s.direction).toBe("no effect");
});
