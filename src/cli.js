#!/usr/bin/env bun
// Check one claim, or run a gold file and write a submission the official scorer reads.
//   bun src/cli.js "Semax sharpens focus and speeds up learning"
//   bun src/cli.js --gold evidence/cognitive-claims.jsonl --out out/ours.jsonl
//   bun src/cli.js --gold <official>/data/gold/claims.jsonl --compounds <official>/data/compounds.csv --out out/official.jsonl
import { auditClaim, compoundsFromCsv, pubmedClient, VERDICT_TEXT } from "./audit.js";

const args = Bun.argv.slice(2);
const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const root = new URL("..", import.meta.url).pathname;
const client = pubmedClient();
const compounds = compoundsFromCsv(await Bun.file(opt("--compounds") || `${root}evidence/compounds.csv`).text());

function show(card) {
  console.log(`\n${card.claim}\n  compound: ${card.compound ?? "none found"} | claimed rung: ${card.rung ?? "none"} | population: ${card.population}`);
  console.log(`  verdict: ${card.verdict} (${card.verdictText ?? VERDICT_TEXT[card.verdict]}). ${card.reason}`);
  if (card.counts.all !== undefined)
    console.log(`  records: ${card.counts.all} matching, ${card.counts.human} human, ${card.counts.humanRct} human trials, ${card.counts.animal} animal-only`);
  for (const c of card.caveats) console.log(`  caveat: ${c}`);
  for (const s of card.studies.slice(0, 5))
    console.log(`  - PMID ${s.pmid} (${s.year}) ${s.design}, ${s.population}, ${s.direction}: ${s.title.slice(0, 90)}`);
}

const gold = opt("--gold");
if (gold) {
  const items = (await Bun.file(gold).text()).split("\n").filter(Boolean).map(JSON.parse);
  const lines = [], allCards = [];
  for (const item of items) {
    const card = await auditClaim(item.claim, { compounds, compoundName: item.compound, client });
    show(card);
    allCards.push({ id: item.id, source: item.claim_source ?? null,
      ...card, studies: card.studies.map(({ text, ...keep }) => keep) });
    // Cite the studies the verdict actually rests on, not the first three read.
    const cited = card.studies.filter(s => s.counted).concat(card.studies.filter(s => !s.counted));
    lines.push(JSON.stringify({ id: item.id, verdict: card.verdict,
      cited_ids: cited.slice(0, 3).map(s => `PMID:${s.pmid}`), note: card.reason }));
  }
  const out = opt("--out") || "out/submission.jsonl";
  await Bun.write(out, lines.join("\n") + "\n");
  const cards = out.replace(/\.jsonl$/, "") + "-cards.json";
  await Bun.write(cards, JSON.stringify({ ranAt: new Date().toISOString(), cards: allCards }, null, 1));
  console.log(`\nwrote ${lines.length} verdicts to ${out} and full cards to ${cards}`);
} else if (args[0]) {
  show(await auditClaim(args.filter(a => !a.startsWith("--") && a !== opt("--compounds")).join(" "), { compounds, client }));
} else {
  console.log('usage: bun src/cli.js "<claim>"  |  bun src/cli.js --gold <claims.jsonl> --out <file>');
}
