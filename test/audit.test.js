import { test, expect } from "bun:test";
import { parsePubmedXml, describeStudy, parseClaim, buildQueries, decideVerdict, caveats,
  auditClaim, parseCsv, compoundsFromCsv, rungOf, pubmedClient, isTreatment, relevantStudies, evidenceTier } from "../src/audit.js";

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
