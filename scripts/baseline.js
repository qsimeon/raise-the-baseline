#!/usr/bin/env bun
// The baseline the demo page compares against: the same searches and the same
// claim parsing, deciding from record counts alone, reading no abstract.
//   bun scripts/baseline.js --gold <claims.jsonl> --compounds <compounds.csv> --out out/baseline.jsonl
import { parseClaim, buildQueries, compoundsFromCsv, pubmedClient } from "../src/audit.js";

const args = Bun.argv.slice(2);
const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const root = new URL("..", import.meta.url).pathname;
const client = pubmedClient();
const compounds = compoundsFromCsv(await Bun.file(opt("--compounds") || `${root}evidence/compounds.csv`).text());
const items = (await Bun.file(opt("--gold")).text()).split("\n").filter(Boolean).map(JSON.parse);

const lines = [];
for (const item of items) {
  const parsed = parseClaim(item.claim, compounds, item.compound);
  let verdict = "no_evidence_found", counts = {};
  if (parsed.compound) {
    const q = buildQueries(parsed);
    for (const k of ["humanRct", "human", "animal", "all"]) counts[k] = (await client.search(q[k], 0)).count;
    verdict = counts.humanRct > 0 ? "rct_supported" : counts.human > 0 ? "human_uncontrolled"
      : counts.animal > 0 ? "animal_only" : "no_evidence_found";
  }
  console.log(`${item.id} ${verdict} ${JSON.stringify(counts)}`);
  lines.push(JSON.stringify({ id: item.id, verdict, cited_ids: [],
    note: `Record counts only: ${counts.humanRct ?? 0} human trials, ${counts.human ?? 0} human records, ${counts.animal ?? 0} animal.` }));
}
const out = opt("--out") || "out/baseline.jsonl";
await Bun.write(out, lines.join("\n") + "\n");
console.log(`wrote ${lines.length} count-only verdicts to ${out}`);
