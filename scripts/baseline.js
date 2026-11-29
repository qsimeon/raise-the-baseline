#!/usr/bin/env bun
// The baseline the demo page compares against: the auditor itself, with the same
// claim parsing, refusals, searches and widening, deciding from record counts
// instead of reading abstracts. The only difference is the reading.
//   bun scripts/baseline.js --gold <claims.jsonl> --compounds <compounds.csv> --out out/baseline.jsonl
import { auditClaim, compoundsFromCsv, pubmedClient } from "../src/audit.js";

const args = Bun.argv.slice(2);
const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const root = new URL("..", import.meta.url).pathname;
const client = pubmedClient();
const compounds = compoundsFromCsv(await Bun.file(opt("--compounds") || `${root}evidence/compounds.csv`).text());
const items = (await Bun.file(opt("--gold")).text()).split("\n").filter(Boolean).map(JSON.parse);

const lines = [];
for (const item of items) {
  const r = await auditClaim(item.claim, { compounds, compoundName: item.compound, client, countOnly: true });
  console.log(`${item.id} ${r.verdict} ${JSON.stringify(r.counts)}`);
  lines.push(JSON.stringify({ id: item.id, verdict: r.verdict, cited_ids: [], note: r.reason }));
}
const out = opt("--out") || "out/baseline.jsonl";
await Bun.write(out, lines.join("\n") + "\n");
console.log(`wrote ${lines.length} count-only verdicts to ${out}`);
