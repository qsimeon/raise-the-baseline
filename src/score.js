#!/usr/bin/env bun
// Score a submission against a gold file, offline. Mirrors the official scorer's
// headline numbers so you can see where you stand without waiting on it.
//
//   bun src/score.js --gold evidence/cognitive-claims.jsonl --submission out/ours.jsonl
//
// Why macro F1 and not accuracy: the verdicts are unbalanced, so always answering
// the commonest one scores well on accuracy and badly on macro F1. The best constant
// answer is printed next to your score. Beat it.
import { VERDICTS } from "./audit.js";

export function macroF1(pairs) {
  const classes = [...new Set(pairs.map(([g]) => g))].sort();
  const perClass = {};
  const f1s = [];
  for (const cls of classes) {
    const tp = pairs.filter(([g, p]) => g === cls && p === cls).length;
    const fp = pairs.filter(([g, p]) => g !== cls && p === cls).length;
    const fn = pairs.filter(([g, p]) => g === cls && p !== cls).length;
    const precision = tp + fp ? tp / (tp + fp) : 0;
    const recall = tp + fn ? tp / (tp + fn) : 0;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
    perClass[cls] = { n: pairs.filter(([g]) => g === cls).length, precision, recall, f1 };
    f1s.push(f1);
  }
  return { macro: f1s.length ? f1s.reduce((a, b) => a + b, 0) / f1s.length : 0, perClass };
}

// The best single answer, repeated for every item. The honest floor.
export function bestConstant(pairs) {
  let best = { verdict: "", accuracy: 0, macro: 0 };
  for (const cand of [...new Set(pairs.map(([g]) => g))].sort()) {
    const as = pairs.map(([g]) => [g, cand]);
    const accuracy = as.filter(([g, p]) => g === p).length / (as.length || 1);
    const { macro } = macroF1(as);
    if (macro > best.macro || (macro === best.macro && accuracy > best.accuracy)) best = { verdict: cand, accuracy, macro };
  }
  return best;
}

export function score(gold, submission) {
  const subById = new Map(submission.filter(s => s.id).map(s => [s.id, s]));
  const pairs = [];
  const missing = [];
  const invalid = [];
  for (const g of gold) {
    const s = subById.get(g.id);
    if (!s) { missing.push(g.id); pairs.push([g.verdict, "__missing__"]); continue; }
    if (!VERDICTS.includes(s.verdict)) invalid.push(`${g.id}: ${s.verdict}`);
    pairs.push([g.verdict, s.verdict]);
  }
  const n = pairs.length;
  const accuracy = n ? pairs.filter(([g, p]) => g === p).length / n : 0;
  const { macro, perClass } = macroF1(pairs);
  const confusion = {};
  for (const [g, p] of pairs) if (g !== p) confusion[`${g} -> ${p}`] = (confusion[`${g} -> ${p}`] || 0) + 1;
  const cited = submission.flatMap(s => s.cited_ids || []);
  return {
    n, accuracy, macroF1: macro, perClass, confusion,
    baseline: bestConstant(pairs),
    missing, invalid,
    unconfirmedGold: gold.filter(g => !g.confirmed_by).length,
    citations: { total: cited.length, wellFormed: cited.filter(c => /^(PMID:\d+|NCT\d{8}|PMC\d+)$/i.test(c)).length },
  };
}

export function report(r) {
  const pct = x => (x * 100).toFixed(1).padStart(5);
  const lines = [
    "=".repeat(68),
    `scored ${r.n} items     accuracy ${pct(r.accuracy)}%     macro F1 ${r.macroF1.toFixed(3)}`,
    `best constant answer ("${r.baseline.verdict}")   accuracy ${pct(r.baseline.accuracy)}%     macro F1 ${r.baseline.macro.toFixed(3)}`,
    `beats that floor on macro F1: ${r.macroF1 > r.baseline.macro}`,
    "-".repeat(68),
  ];
  for (const [cls, v] of Object.entries(r.perClass))
    lines.push(`  ${cls.padEnd(22)} n=${String(v.n).padStart(2)}  P ${v.precision.toFixed(2)}  R ${v.recall.toFixed(2)}  F1 ${v.f1.toFixed(2)}`);
  if (Object.keys(r.confusion).length) {
    lines.push("-".repeat(68), "  mistakes:");
    for (const [k, c] of Object.entries(r.confusion).sort((a, b) => b[1] - a[1])) lines.push(`    ${c}x  ${k}`);
  }
  if (r.citations.total)
    lines.push("-".repeat(68), `  citations: ${r.citations.total} given, ${r.citations.wellFormed} well formed`);
  if (r.missing.length) lines.push(`  MISSING ${r.missing.length} items: ${r.missing.slice(0, 5).join(", ")}`);
  if (r.invalid.length) lines.push(`  INVALID verdicts: ${r.invalid.slice(0, 5).join(", ")}`);
  if (r.unconfirmedGold) lines.push(`  WARNING: ${r.unconfirmedGold} of ${r.n} gold labels have confirmed_by: null. Say so when you demo.`);
  lines.push("=".repeat(68));
  return lines.join("\n");
}

const readJsonl = async path => (await Bun.file(path).text()).split("\n").filter(Boolean).map(JSON.parse);

if (import.meta.main) {
  const args = Bun.argv.slice(2);
  const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
  const goldPath = opt("--gold") || "evidence/cognitive-claims.jsonl";
  const subPath = opt("--submission");
  if (!subPath) {
    console.log("usage: bun src/score.js --submission out/ours.jsonl [--gold evidence/cognitive-claims.jsonl]");
    process.exit(1);
  }
  console.log(report(score(await readJsonl(goldPath), await readJsonl(subPath))));
}
