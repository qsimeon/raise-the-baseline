// Offline tests. The saved PubMed response in fixtures/ means no network is needed.
//   bun test
import { expect, test, describe } from "bun:test";
import {
  parsePubmedXml, describeStudy, decideVerdict, parseClaim, parseCsv, compoundsFromCsv,
  conclusionText, readDirection, sampleSize, studyWeight, rungOf, findCompound,
  buildQueries, caveats, auditClaim, pubmedClient, testsCompound, compoundNames, RUNGS, VERDICTS,
} from "../src/audit.js";

const xml = await Bun.file(new URL("fixtures/pubmed-sample.xml", import.meta.url)).text();
const compounds = compoundsFromCsv(await Bun.file(new URL("../evidence/compounds.csv", import.meta.url)).text());
const recs = parsePubmedXml(xml);
const byPmid = id => recs.find(r => r.pmid === id);
const INSULIN = "15288712";   // Intranasal insulin improves memory in humans (healthy, positive)
const SEMA = "41865758";      // Oral semaglutide in early Alzheimer's (patients, null, large)
const OREXIN = "18160631";    // Orexin-A and sleep deprivation (monkeys)
const learn = RUNGS.find(r => r.id === "learn").study;
const perform = RUNGS.find(r => r.id === "perform").study;

describe("parsing", () => {
  test("reads all three fixture records", () => {
    expect(recs).toHaveLength(3);
    expect(byPmid(INSULIN).title).toBe("Intranasal insulin improves memory in humans.");
  });

  test("keeps the labelled sections of a structured abstract", () => {
    const labels = byPmid(SEMA).sections.map(s => s.label);
    expect(labels).toContain("INTERPRETATION");
    expect(labels).toContain("FINDINGS");
  });

  test("conclusionText prefers the labelled conclusion", () => {
    expect(conclusionText(byPmid(SEMA))).toStartWith("Oral semaglutide was not efficacious");
  });

  test("conclusionText falls back to the tail when the abstract is unstructured", () => {
    const c = conclusionText(byPmid(INSULIN));
    expect(c.length).toBeGreaterThan(0);
    expect(c.length).toBeLessThan(byPmid(INSULIN).abstract.length);
  });

  test("parseCsv handles quoted fields containing commas", () => {
    const rows = parseCsv('name,q\nSemax,"a, b"\n');
    expect(rows[0].q).toBe("a, b");
  });
});

describe("reading a result", () => {
  // Regression: the insulin abstract says blood glucose "did not differ" - a control
  // variable - and then reports that recall significantly improved. Reading the whole
  // tail scored this "mixed"; it is a positive trial.
  test("a control variable that did not differ is not a null result", () => {
    expect(describeStudy(byPmid(INSULIN), { outcome: learn }).direction).toBe("positive");
  });

  test("a genuinely null trial still reads as no effect", () => {
    expect(describeStudy(byPmid(SEMA), { outcome: perform }).direction).toBe("no effect");
  });

  test("readDirection ignores adverse-event sentences when the claim is about learning", () => {
    const text = "Adverse events did not differ between groups. Recall significantly improved with treatment.";
    expect(readDirection(text, learn)).toBe("positive");
  });

  test("readDirection reports no effect when the outcome sentence is negative", () => {
    expect(readDirection("Memory did not improve compared with placebo.", learn)).toBe("no effect");
  });

  test("readDirection is unclear when nothing states a direction", () => {
    expect(readDirection("We measured memory in 20 volunteers.", learn)).toBe("unclear");
  });
});

describe("species and population", () => {
  test("a monkey study is an animal study", () => {
    const s = describeStudy(byPmid(OREXIN), { outcome: learn });
    expect(s.design).toBe("animal study");
    expect(s.population).toBe("animals");
  });

  test("healthy volunteers are healthy people", () => {
    expect(describeStudy(byPmid(INSULIN), { outcome: learn }).population).toBe("healthy people");
  });

  test("a patient trial is not reclassified as healthy by its control group", () => {
    expect(describeStudy(byPmid(SEMA), { outcome: perform }).population).toBe("patients");
  });

  // Regression: MeSH indexing lags, so a new human trial can carry no MeSH at all.
  // Without a text fallback it read as an animal study and was dropped from the verdict.
  test("a human trial with no MeSH terms is still human", () => {
    const rec = { pmid: "1", title: "A randomised trial of X in adults", journal: "J", language: "eng",
      abstract: "We randomly assigned 40 participants. Memory significantly improved.",
      sections: [], mesh: [], pubTypes: ["Randomized Controlled Trial"], year: "2026" };
    const s = describeStudy(rec, { outcome: learn });
    expect(s.population).not.toBe("animals");
    expect(s.design).toBe("randomised trial");
  });
});

describe("sample size", () => {
  test("prefers the number randomised over the number screened", () => {
    // The semaglutide abstract screened 9981 and randomised 3808.
    expect(sampleSize(byPmid(SEMA).abstract)).toBe(3808);
  });

  test("finds a count through an intervening adjective", () => {
    expect(sampleSize("mood in 38 healthy subjects (24 males)")).toBe(38);
  });

  test("returns null when no size is stated", () => {
    expect(sampleSize("We studied memory in volunteers.")).toBeNull();
  });
});

describe("weighing trials", () => {
  const trial = (o = {}) => ({ design: "randomised trial", population: "patients", direction: "positive",
    n: null, postHoc: false, meta: false, rung: "perform", ...o });

  test("a bigger trial weighs more", () => {
    expect(studyWeight(trial({ n: 1000 }))).toBeGreaterThan(studyWeight(trial({ n: 20 })));
  });

  test("a post-hoc finding weighs less than the same trial planned", () => {
    expect(studyWeight(trial({ n: 200, postHoc: true }))).toBeLessThan(studyWeight(trial({ n: 200 })));
  });

  test("a meta-analysis weighs more than one trial of the same size", () => {
    expect(studyWeight(trial({ n: 200, meta: true }))).toBeGreaterThan(studyWeight(trial({ n: 200 })));
  });
});

describe("verdicts", () => {
  const parsed = (o = {}) => ({ vague: false, compound: { name: "X" }, population: "any", rung: "perform", ...o });
  const counts = (o = {}) => ({ humanRct: 1, human: 1, humanAnyPopulation: 1, animal: 0, all: 1, russian: 0, ...o });
  const trial = (o = {}) => ({ design: "randomised trial", population: "patients", direction: "positive",
    n: null, postHoc: false, meta: false, rung: "perform", ...o });

  // Regression: one small post-hoc positive used to outvote a large null trial,
  // because any positive at all returned rct_supported.
  test("a large null trial outweighs a small post-hoc positive", () => {
    const d = decideVerdict(parsed(), counts({ humanRct: 2, human: 2, all: 2 }), [
      trial({ direction: "no effect", n: 313 }),
      trial({ direction: "positive", n: 20, postHoc: true }),
    ]);
    expect(d.verdict).toBe("contradicted");
  });

  test("a large positive trial outweighs a small null", () => {
    const d = decideVerdict(parsed(), counts({ humanRct: 2, human: 2, all: 2 }), [
      trial({ direction: "positive", n: 500 }),
      trial({ direction: "no effect", n: 12 }),
    ]);
    expect(d.verdict).toBe("rct_supported");
  });

  test("vague claims are not factual claims", () => {
    expect(decideVerdict(parsed({ vague: true }), {}, []).verdict).toBe("not_a_factual_claim");
  });

  test("an unknown compound yields no evidence found", () => {
    expect(decideVerdict(parsed({ compound: null }), {}, []).verdict).toBe("no_evidence_found");
  });

  test("human records without a matching trial are uncontrolled", () => {
    const d = decideVerdict(parsed(), counts({ humanRct: 0, human: 5 }), []);
    expect(d.verdict).toBe("human_uncontrolled");
  });

  test("animal records only", () => {
    const d = decideVerdict(parsed(), counts({ humanRct: 0, human: 0, animal: 7 }), []);
    expect(d.verdict).toBe("animal_only");
  });

  test("a healthy-people claim ignores trials in patients", () => {
    const d = decideVerdict(parsed({ population: "healthy" }), counts({ humanRct: 1, human: 1 }),
      [trial({ population: "patients", direction: "positive", n: 400 })]);
    expect(d.verdict).not.toBe("rct_supported");
  });

  test("every verdict returned is in the official vocabulary", () => {
    const all = [
      decideVerdict(parsed({ vague: true }), {}, []),
      decideVerdict(parsed({ compound: null }), {}, []),
      decideVerdict(parsed(), counts(), [trial()]),
      decideVerdict(parsed(), counts({ humanRct: 0, human: 3 }), []),
      decideVerdict(parsed(), counts({ humanRct: 0, human: 0, animal: 2 }), []),
      decideVerdict(parsed(), counts({ humanRct: 0, human: 0, animal: 0, all: 0 }), []),
    ];
    for (const d of all) expect(VERDICTS).toContain(d.verdict);
  });
});

describe("claims and queries", () => {
  test("finds the compound named in a claim", () => {
    expect(findCompound("Semax sharpens focus", compounds).name).toBe("Semax");
  });

  test("prefers the longest alias match", () => {
    expect(findCompound("intranasal insulin improves memory", compounds).name).toBe("Intranasal insulin");
  });

  test("reads the claimed rung", () => {
    expect(parseClaim("Semax helps you learn faster", compounds).rung).toBe("learn");
    expect(parseClaim("Semax keeps you alert", compounds).rung).toBe("alert");
  });

  test("marks a healthy-people claim", () => {
    expect(parseClaim("Semax works in healthy adults", compounds).population).toBe("healthy");
  });

  test("a vague claim with no outcome is vague", () => {
    expect(parseClaim("Semax supports overall brain wellness", compounds).vague).toBe(true);
  });

  test("a vague word plus a real outcome is still checkable", () => {
    expect(parseClaim("Semax supports memory", compounds).vague).toBe(false);
  });

  test("queries restrict to humans, trials and the population", () => {
    const q = buildQueries(parseClaim("Semax improves memory in healthy adults", compounds));
    expect(q.humanRct).toContain("randomized controlled trial[pt]");
    expect(q.humanRct).toContain("humans[mh]");
    expect(q.humanRct).toContain("healthy");
    expect(q.animal).toContain("NOT humans[mh]");
  });

  test("rungOf picks the highest rung mentioned", () => {
    expect(rungOf("transfer to novel problems", "study")).toBe("transfer");
  });
});

describe("caveats", () => {
  test("flags that the human records are in patients", () => {
    const c = caveats(parseClaim("Semax improves memory in healthy adults", compounds),
      { human: 1, humanAnyPopulation: 20, all: 20, russian: 0 }, []);
    expect(c.join(" ")).toContain("in patients");
  });

  test("flags a mostly Russian-language literature", () => {
    const c = caveats(parseClaim("Semax improves memory", compounds),
      { human: 10, humanAnyPopulation: 10, all: 10, russian: 5 }, []);
    expect(c.join(" ")).toContain("Russian");
  });

  test("flags when human studies never measured the claimed gain", () => {
    const c = caveats(parseClaim("Semax helps you transfer skills to new problems", compounds),
      { human: 3, humanAnyPopulation: 3, all: 3, russian: 0 },
      [{ population: "healthy people", rung: "alert" }]);
    expect(c.join(" ")).toContain("Alert");
  });
});

describe("auditClaim end to end, offline", () => {
  // A fake client so the whole pipeline runs with no network.
  const client = {
    async search(term) {
      const rct = /randomized controlled trial\[pt\]/.test(term);
      const animal = /NOT humans\[mh\]/.test(term);
      if (animal) return { count: 0, ids: [] };
      return { count: rct ? 1 : 2, ids: rct ? [INSULIN] : [INSULIN, SEMA] };
    },
    async fetch(ids) { return ids.map(byPmid).filter(Boolean); },
  };

  test("produces a card with a verdict, studies and the queries it ran", async () => {
    const card = await auditClaim("Intranasal insulin improves memory in healthy adults", { compounds, client });
    expect(card.compound).toBe("Intranasal insulin");
    expect(card.rung).toBe("learn");
    expect(card.population).toBe("healthy");
    expect(VERDICTS).toContain(card.verdict);
    expect(card.studies.length).toBeGreaterThan(0);
    expect(card.queries.humanRct).toContain("humans[mh]");
  });

  test("a vague claim short-circuits before any search", async () => {
    let searched = false;
    const spy = { async search() { searched = true; return { count: 0, ids: [] }; }, async fetch() { return []; } };
    const card = await auditClaim("Semax supports overall wellness", { compounds, client: spy });
    expect(card.verdict).toBe("not_a_factual_claim");
    expect(searched).toBe(false);
  });
});

describe("pubmed client", () => {
  test("retries a 429 and then succeeds", async () => {
    let calls = 0;
    const fake = async () => {
      calls++;
      if (calls < 3) return { ok: false, status: 429 };
      return { ok: true, async json() { return { esearchresult: { count: "7", idlist: ["1"] } }; } };
    };
    const c = pubmedClient(fake, 1, { retries: 4 });
    const r = await c.search("anything");
    expect(calls).toBe(3);
    expect(r.count).toBe(7);
  });

  test("gives up after the retry budget and reports the status", async () => {
    const fake = async () => ({ ok: false, status: 429 });
    const c = pubmedClient(fake, 1, { retries: 1 });
    await expect(c.search("anything")).rejects.toThrow("PubMed 429");
  });

  test("does not retry a 400", async () => {
    let calls = 0;
    const fake = async () => { calls++; return { ok: false, status: 400 }; };
    const c = pubmedClient(fake, 1, { retries: 3 });
    await expect(c.search("bad")).rejects.toThrow("PubMed 400");
    expect(calls).toBe(1);
  });
});

describe("gave the compound, or only measured it", () => {
  const names = ["irisin", "fndc5"];

  test("a trial that administers the compound counts", () => {
    const rec = { title: "Intranasal insulin and memory", abstract: "Participants received intranasal insulin administration for 8 weeks." };
    expect(testsCompound(rec, ["intranasal insulin", "insulin"])).toBe(true);
  });

  // Regression: biomarker trials mention the molecule constantly and test nothing about
  // taking it. Counting them as trials of the compound produced false rct_supported.
  test("a trial that only measures the compound does not count", () => {
    const rec = { title: "Serum irisin and cognition in older adults",
      abstract: "Circulating irisin concentrations were associated with memory scores across 200 participants." };
    expect(testsCompound(rec, names)).toBe(false);
  });

  test("with no compound names we do not guess", () => {
    expect(testsCompound({ title: "x", abstract: "y" }, [])).toBe(true);
  });

  test("compoundNames includes aliases and drops short ones", () => {
    expect(compoundNames({ name: "Irisin", aliases: ["FNDC5", "x"] })).toEqual(["irisin", "fndc5"]);
  });

  test("human records that only measured the compound fall through to animal evidence", () => {
    const parsed = { vague: false, compound: { name: "Irisin" }, population: "any", rung: "learn" };
    const counts = { humanRct: 5, human: 20, humanAnyPopulation: 20, animal: 100, all: 120, russian: 0 };
    const measured = { design: "randomised trial", population: "patients", direction: "positive",
      n: 200, postHoc: false, meta: false, testsCompound: false, rung: "learn" };
    const d = decideVerdict(parsed, counts, [measured]);
    expect(d.verdict).toBe("animal_only");
    expect(d.reason).toContain("none gave the compound");
  });

  test("and to no evidence found when there is no animal work either", () => {
    const parsed = { vague: false, compound: { name: "Irisin" }, population: "any", rung: "learn" };
    const counts = { humanRct: 1, human: 3, humanAnyPopulation: 3, animal: 0, all: 3, russian: 0 };
    const measured = { design: "randomised trial", population: "patients", direction: "positive",
      n: 50, postHoc: false, meta: false, testsCompound: false, rung: "learn" };
    expect(decideVerdict(parsed, counts, [measured]).verdict).toBe("no_evidence_found");
  });
});
