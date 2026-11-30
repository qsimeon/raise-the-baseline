// What the page and the slides both draw: the ladder, the drop, an evidence
// card, the molecule cards, the biology table, the scoreboard, and the live checker.
import { auditClaim, compoundsFromCsv, pubmedClient, RUNGS } from "../src/audit.js";

export const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const HIGH = new Set(["learn", "keep", "transfer"]);
const STANDING = { rct_supported: "supported", contradicted: "failed", not_a_factual_claim: "uncheckable" };

export const loadData = async () => (await fetch("data.json")).json();

export function ladderHtml(data) {
  return [...data.rungs].reverse().map(r =>
    `<div class="rung${HIGH.has(r.id) ? " high" : ""}"><b>${esc(r.label)}</b><span>${esc(r.text)}</span></div>`).join("");
}

const QUERY_LABEL = { humanRct: "randomised trials in people", human: "studies in people",
  humanAnyPopulation: "people, any population", animal: "animal studies", all: "every record",
  russian: "Russian-language records" };

const pubmed = pmid => `<a href="https://pubmed.ncbi.nlm.nih.gov/${esc(pmid)}/" target="_blank" rel="noopener">PMID ${esc(pmid)}</a>`;
const popLabel = p => ({ alzheimer: "Alzheimer's", adhd: "ADHD", hiv: "HIV" })[p] ?? p;
const whoLabel = c => c.population === "healthy" ? "healthy people" : c.population && c.population !== "any" ? `people with ${popLabel(c.population)}` : "people";
const studyLine = s => `<span class="study${s.counted ? "" : " out"}"><b>${esc(s.title)}</b><br>${pubmed(s.pmid)}, ${esc(s.year)}, ${esc(s.journal || "")} &middot; ${esc(s.design)} in ${esc(s.population)} &middot; result ${esc(s.direction)}${s.counted ? " &middot; <b>fits the claim</b>" : s.why ? ` &middot; set aside: ${esc(s.why)}` : ""}</span>`;

export function cardHtml(data, c, { live = false } = {}) {
  const kept = c.studies.filter(s => s.counted), out = c.studies.filter(s => !s.counted);
  const studies = kept.map(studyLine).join("")
    + (out.length ? `<details class="more"><summary>${out.length} more read and set aside, each with the reason</summary>${out.map(studyLine).join("")}</details>` : "");
  const caveats = c.caveats?.length ? `<ul>${c.caveats.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : "";
  const counts = c.counts && c.counts.all !== undefined
    ? `<p class="counts">${c.counts.all} records mention this compound and this outcome: ${c.counts.human} in ${esc(whoLabel(c))}, ${c.counts.humanRct} randomised trials, ${c.counts.animal} animal only.</p>` : "";
  const rung = c.rung ? ` &middot; claims <b style="color:var(--ink)">${esc(data.rungs.find(r => r.id === c.rung)?.label ?? c.rung)}</b>` : "";
  const who = c.population && c.population !== "any" ? ` &middot; in ${esc(whoLabel(c))}` : "";
  const queries = live && c.queries
    ? `<details class="more"><summary>Every search it ran</summary><p class="q">${Object.entries(c.queries).map(([k, q]) => `${esc(QUERY_LABEL[k] ?? k)}: ${esc(q)}`).join("<br>")}</p></details>`
    : c.query ? `<details class="more"><summary>The search in people</summary><p class="q">${esc(c.query)}</p></details>` : "";
  return `<h4>${esc(c.claim)}</h4>
    <p class="meta">${esc(c.compound ?? "no compound recognised")}${rung}${who}</p>
    <p class="verdict"><span class="tag ${c.standing ?? "unproven"}">${esc(c.verdictText ?? c.verdict)}</span></p>
    <p class="reason">${esc(c.reason)}</p>${counts}${caveats}${studies}${queries}`;
}

// Follow one claim step by step, on its real data.
const WALK = [
  ["Claim", "A sentence as it is sold. Three things in it decide everything after: the compound, the gain it promises, and who it is for."],
  ["Promise", "The gain sets the rung. A study only counts if it measured that rung or higher, in the same kind of people."],
  ["Search", "Every record that names the compound and the gain, then narrowed to people, to the claimed group, and to randomised trials."],
  ["Read", "For each paper, we read the results sentences about the claimed gain and mark what they found."],
  ["Which papers fit", "A paper fits only if the compound was given, to the claimed group, measuring the claimed gain. Each one set aside says why."],
  ["What it shows", "The trials that fit decide it. One trial with a benefit does not outvote two that found none."],
];
const DIRECTION = { positive: "benefit", "no effect": "no effect", worse: "worse", mixed: "mixed", unclear: "unclear" };
const WHO = /\b(healthy (adults|people|volunteers)|alzheimer['’]s disease|older adults|after sleep loss|sleep[- ]deprived \w+|in people|in humans)\b/i;

function markClaim(c) {
  let html = esc(c.claim);
  const wrap = (re, cls) => { html = html.replace(re, m => `<mark class="${cls}">${m}</mark>`); };
  if (c.compound) wrap(new RegExp(c.compound.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), "m-compound");
  const r = RUNGS.find(x => x.id === c.rung);
  if (r) wrap(new RegExp(r.claim.source, "gi"), "m-gain");
  wrap(WHO, "m-who");
  return html;
}

export const canWalk = c => !!(c.counts && c.counts.all !== undefined);

export function walkHtml(data, c) {
  const rungs = [...data.rungs].reverse();
  const claimed = data.rungs.find(r => r.id === c.rung);
  const who = c.population === "any" ? "anyone" : whoLabel(c);
  const disease = c.population && !["any", "healthy"].includes(c.population);
  const n = c.counts, max = Math.max(1, n.all);
  const funnel = [
    [`name ${c.compound} and the gain`, n.all, ""],
    ...(c.population === "healthy" ? [["in people, any group", n.humanAnyPopulation ?? n.human, ""], ["in healthy people", n.human, ""]]
      : [[`in ${whoLabel(c)}`, n.human, ""]]),
    ["randomised trials in that group", n.humanRct, "rct"],
    ["in animals only", n.animal, "animal"],
  ];
  const rows = c.studies.map((s, i) => `<li class="${s.counted ? "in" : "out"}" style="--i:${i}">
      <span class="dir d-${esc((s.direction || "unclear").replace(" ", "-"))}">${esc(DIRECTION[s.direction] ?? s.direction)}</span>
      <span class="t"><span title="${esc(s.title)}">${esc(s.title)}</span><small>${esc(s.year)} &middot; ${esc(s.design)} &middot; ${pubmed(s.pmid)}</small><em class="why">${s.counted ? "fits the claim" : `set aside: ${esc(s.why ?? "does not match")}`}</em></span></li>`).join("");
  const kept = c.studies.filter(s => s.counted).length;
  const list = c.studies.length ? `<ol class="wlist">${rows}</ol>`
    : `<p class="empty">No paper in people matched, so there was nothing to read. ${n.animal ? `The ${n.animal} records that match are in animals.` : ""}</p>`;
  const deciding = c.studies.find(s => s.counted && s.design === "randomised trial" && s.direction !== "unclear");
  return `<div class="walk" data-at="0">
  <ol class="wrail">${WALK.map(([label], i) => `<li><button type="button" data-step="${i}"><i>${i + 1}</i>${esc(label)}</button></li>`).join("")}</ol>
  <p class="wcap"></p>
  <div class="wstage">
    <div class="wpane" data-pane="0"><p class="wclaim">“${markClaim(c)}”</p>
      <p class="wkey"><mark class="m-compound">compound</mark> <mark class="m-gain">gain</mark> <mark class="m-who">who</mark></p></div>
    <div class="wpane" data-pane="1"><div class="wpromise">
      <div class="mini">${rungs.map(r => `<span class="${r.id === c.rung ? "hit" : ""}">${esc(r.label)}</span>`).join("")}</div>
      <dl><dt>Compound</dt><dd>${esc(c.compound)}</dd><dt>Promises</dt><dd>${claimed ? `${esc(claimed.label)}: ${esc(claimed.text)}` : "no gain on the ladder"}</dd><dt>For</dt><dd>${esc(who)}${disease ? `<small>For a claim about a condition, any memory or thinking test counts.</small>` : ""}</dd></dl></div></div>
    <div class="wpane" data-pane="2"><div class="funnel">${funnel.map(([label, v, cls]) =>
      `<div class="${cls}"><b>${v}</b><i style="--w:${Math.max(v ? 1.5 : 0, (v / max) * 100).toFixed(1)}%"></i><span>${esc(label)}</span></div>`).join("")}</div>
      ${c.queries ? `<details class="more"><summary>Every search sent to PubMed</summary><p class="q">${Object.entries(c.queries).map(([k, q]) => `${esc(QUERY_LABEL[k] ?? k)}: ${esc(q)}`).join("<br>")}</p></details>`
        : c.query ? `<details class="more"><summary>The search in people, as sent to PubMed</summary><p class="q">${esc(c.query)}</p></details>` : ""}</div>
    <div class="wpane wlistpane" data-pane="3 4"><p class="wsum"><span class="s3">${c.studies.length} abstracts read.</span><span class="s4">${kept} fit the claim, ${c.studies.length - kept} set aside.</span></p>${list}</div>
    <div class="wpane" data-pane="5"><p class="verdict"><span class="tag ${c.standing ?? "unproven"}">${esc(c.verdictText ?? c.verdict)}</span></p>
      <p class="reason">${esc(c.reason)}</p>
      ${deciding ? `<p class="wdecide">Read this one first: ${esc(deciding.title)} (${esc(deciding.year)}), ${pubmed(deciding.pmid)}.</p>` : ""}
      ${c.caveats?.length ? `<ul>${c.caveats.slice(0, 3).map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}</div>
  </div>
  <div class="wnav"><button type="button" class="ghost" data-go="-1">Back</button><button type="button" data-go="1">Next</button></div>
</div>`;
}

// Returns a controller so the slides can step through it with the arrow keys.
export function wireWalk(root, start = 0) {
  const w = root.querySelector(".walk");
  const cap = w.querySelector(".wcap"), next = w.querySelector('[data-go="1"]'), back = w.querySelector('[data-go="-1"]');
  const ctl = {
    at: 0, count: WALK.length,
    go(i) {
      ctl.at = Math.max(0, Math.min(WALK.length - 1, i));
      w.dataset.at = String(ctl.at);
      w.querySelectorAll(".wrail button").forEach((b, j) => { b.classList.toggle("on", j === ctl.at); b.classList.toggle("done", j < ctl.at); });
      w.querySelectorAll(".wpane").forEach(p => p.classList.toggle("on", p.dataset.pane.split(" ").includes(String(ctl.at))));
      cap.textContent = WALK[ctl.at][1];
      back.disabled = ctl.at === 0;
      next.disabled = ctl.at === WALK.length - 1;
      next.textContent = ctl.at < WALK.length - 1 ? `Next: ${WALK[ctl.at + 1][0].toLowerCase()}` : "Done";
    },
  };
  w.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.step) ctl.go(Number(b.dataset.step));
    if (b.dataset.go) ctl.go(ctl.at + Number(b.dataset.go));
  });
  ctl.go(start);
  return ctl;
}

const mark = (v, scope = "") => ({ yes: '<span class="y">yes</span>', no: '<span class="n">no</span>', failed: '<span class="n">failed</span>',
  partly: '<span class="pp">partly</span>', unclear: '<span class="pp">unclear</span>', "not shown": '<span class="u">not shown</span>' }[v]
  ?? '<span class="u">unknown</span>') + (scope ? ` <small class="u">${esc(scope)}</small>` : "");

export function plausHtml(p, { notes = true } = {}) {
  const sources = r => r.sources?.length
    ? r.sources.map((id, i) => `<a href="https://pubmed.ncbi.nlm.nih.gov/${esc(id)}/" target="_blank" rel="noopener" title="PMID ${esc(id)}">${notes ? esc(id) : i + 1}</a>`).join(" ")
    : "";
  return `<div class="scroller"><table class="plain"><thead><tr><th>Compound</th>${p.steps.map(s => `<th title="${esc(s.ask)}">${esc(s.label)}</th>`).join("")}${notes ? "<th>Note</th>" : ""}<th>Papers</th></tr></thead><tbody>`
    + p.rows.map(r => `<tr><td class="cmp">${MOLECULES[r.compound]?.img ? `<img class="thumb" src="img/mol/${MOLECULES[r.compound].img}.png" alt="" width="56" height="56" loading="lazy">` : `<span class="thumb none">${r.compound === "Klotho" ? "protein" : "mixture"}</span>`}<span class="cname"><button type="button" class="molname" data-mol="${esc(r.compound)}">${esc(r.compound)}</button><small class="${notPeptide(r.compound) ? "np" : ""}">${esc(MOLECULES[r.compound]?.type ?? "")}</small></span></td>${p.steps.map(s => `<td class="c">${mark(r[s.id], s.id === "person" ? r.personScope : "")}</td>`).join("")}${notes ? `<td style="color:var(--mid)">${esc(r.note)}</td>` : ""}<td class="from">${sources(r)}${/label/.test(r.by ?? "") ? `${r.sources?.length ? " " : ""}<small>and the drug label</small>` : ""}</td></tr>`).join("")
    + `</tbody></table></div>`;
}

export function scoreHtml(g) {
  const groups = Object.entries(g.controls.byGroup).map(([group, c]) => `${c.right} of ${c.total} ${group.replace(/_/g, " ")}`).join(", ");
  return `
  <div><b>${g.agree}/${g.total}</b><span>match the organisers' answers</span></div>
  <div><b>${g.macroF1.toFixed(2)}</b><span>macro F1 reading abstracts, against ${g.countingMacroF1.toFixed(2)} from record counts alone and ${g.constantMacroF1.toFixed(2)} for always answering &ldquo;${esc(g.constantAnswer)}&rdquo;</span></div>
  <div><b>${g.controls.right}/${g.controls.total}</b><span>claims built to have an obvious answer: ${esc(groups)}</span></div>`;
}

export function disagreeHtml(g) {
  return g.items.filter(i => !i.agree).map(i => {
    const s = i.studies[0];
    const cite = !s ? " We found nothing to cite."
      : s.counted ? ` The record our answer rests on: PMID ${esc(s.pmid)}, ${esc(s.title)}`
      : ` Nothing we read fit the claim. The closest record: PMID ${esc(s.pmid)}, ${esc(s.title)}`;
    return `<li><b>${esc(i.compound)}</b>: they expect <i>${esc(i.gold)}</i>, we answer <i>${esc(i.ours)}</i>. ${esc(i.note)}${cite}</li>`;
  }).join("");
}

export const EXAMPLES = [
  "Semax sharpens focus and speeds up learning in healthy adults",
  "Dihexa gives lasting long-term memory gains after you stop taking it",
  "Intranasal insulin improves memory in healthy adults",
  "Cerebrolysin improves cognition",
  "Intranasal insulin does not improve memory in healthy adults",
];

// The live checker: one run at a time, cancellable, with a time limit.
export async function mountAuditor(data, { form, input, runBtn, clearBtn, steps, detail, examples }, exampleList = EXAMPLES) {
  const compounds = compoundsFromCsv(await (await fetch("../evidence/compounds.csv")).text());
  let run = null, queued = false;
  const say = html => { steps.innerHTML = html; };
  examples.innerHTML = "Try: " + exampleList.map(x => `<button type="button" data-ex="${esc(x)}">${esc(x)}</button>`).join("");
  examples.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    input.value = b.dataset.ex;
    // A new example replaces a run in flight: stop it, and start this one when it has stopped.
    if (run) { queued = true; run.abort(); } else form.requestSubmit();
  });
  clearBtn.addEventListener("click", () => {
    queued = false;
    if (run) run.abort();
    input.value = ""; detail.hidden = true; detail.innerHTML = ""; steps.textContent = ""; input.focus();
  });
  runBtn.addEventListener("click", () => { if (run) run.abort(); });
  form.addEventListener("submit", async e => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || run) return;
    const mine = run = new AbortController();
    // PubMed is sometimes slow and sometimes silent. Give up after 25 seconds.
    const limit = setTimeout(() => mine.abort(), 25000);
    runBtn.textContent = "Stop";
    detail.hidden = true; detail.innerHTML = "";
    say("<b>Searching PubMed.</b> Counting records in people, in animals, and randomised trials.");
    try {
      const client = pubmedClient(url => fetch(url, { signal: mine.signal }));
      const card = await auditClaim(text, { compounds, client });
      say(card.studies.length ? `<b>Read ${card.studies.length} abstracts.</b> ${card.studies.filter(s => s.counted).length} of them fit the claim. Click the steps to see how it got there.`
        : canWalk(card) ? "<b>No paper in people matched.</b> Click the steps to see the searches." : "");
      const shown = { ...card, standing: STANDING[card.verdict] ?? "unproven", query: card.queries?.human ?? "" };
      detail.classList.toggle("detail", !canWalk(shown));
      if (canWalk(shown)) { detail.innerHTML = walkHtml(data, shown); wireWalk(detail, 5); }
      else detail.innerHTML = cardHtml(data, shown, { live: true });
      detail.hidden = false;
    } catch (err) {
      say(err.name === "AbortError" ? "Stopped. Nothing was read, so there is no answer."
        : `PubMed did not answer: ${esc(err.message)}. Try again in a moment.`);
    } finally {
      clearTimeout(limit);
      if (run === mine) { run = null; runBtn.textContent = "Check"; }
      if (queued) { queued = false; form.requestSubmit(); }
    }
  });
}

// What each molecule is. Six are single peptides; the other four are marked wherever they appear.
// Structures from PubChem; klotho is a protein, so it links to AlphaFold.
export const notPeptide = name => { const t = MOLECULES[name]?.type; return t && t !== "peptide" ? t : ""; };
const PUBCHEM = cid => `https://pubchem.ncbi.nlm.nih.gov/compound/${cid}`;
export const MOLECULES = {
  "Semax": { type: "peptide", kind: "Peptide, 7 amino acids", seq: "Met-Glu-His-Phe-Pro-Gly-Pro", img: "semax", link: PUBCHEM(9811102),
    status: "A registered medicine in Russia, not approved in the US. Since October 2026, federal regulators say they do not intend, under set conditions, to act against pharmacies that compound it. That is not an approval." },
  "Selank": { type: "peptide", kind: "Peptide, 7 amino acids", seq: "Thr-Lys-Pro-Arg-Pro-Gly-Pro", img: "selank", link: PUBCHEM(11765600),
    status: "A registered medicine in Russia, not approved in the US." },
  "Noopept": { type: "small molecule", kind: "Small molecule built from a two-amino-acid peptide", img: "noopept", link: PUBCHEM(180496),
    status: "A registered medicine in Russia, not approved in the US." },
  "Dihexa": { type: "small molecule", kind: "Small molecule made from a piece of angiotensin IV", img: "dihexa", link: PUBCHEM(129010512),
    status: "A research chemical, approved nowhere. The paper on how it works was retracted in 2025." },
  "Cerebrolysin": { type: "peptide mixture", kind: "A mixture of peptides from pig brain, not one molecule",
    status: "Sold as a medicine in parts of Europe and Asia, not approved in the US." },
  "Intranasal insulin": { type: "peptide", kind: "Peptide hormone, 51 amino acids in two chains; the FDA counts it as a protein", img: "insulin-human", link: PUBCHEM(118984375),
    status: "Approved in the US for diabetes, by injection. Not approved as a nasal spray, or for memory." },
  "Orexin-A": { type: "peptide", kind: "Brain peptide, 33 amino acids", img: "orexin-A", link: PUBCHEM(56842143),
    status: "Orexin-A itself is not approved. Drugs that act on its receptors are: blockers for insomnia and, since August 2026, an activator for narcolepsy." },
  "Semaglutide": { type: "peptide", kind: "Peptide, 31 amino acids with a fatty-acid tail", img: "semaglutide", link: PUBCHEM(56843331),
    status: "Approved in the US for diabetes and weight loss (Ozempic, Wegovy), not for memory." },
  "Oxytocin": { type: "peptide", kind: "Peptide hormone, 9 amino acids", img: "oxytocin", link: PUBCHEM(439302),
    status: "Approved in the US as an injection to start labour (Pitocin), not as a nasal spray." },
  "Klotho": { type: "protein", kind: "Protein, 1,012 amino acids, so not a peptide", link: "https://alphafold.ebi.ac.uk/entry/Q9UEF7",
    status: "A research reagent. No approved product." },
};

// What the Protein Data Bank shows for the molecule, from evidence/structures.json.
const STAND = {
  bound: s => `Solved bound to what it acts on (PDB ${s.pdb}, ${s.method}).`,
  "target only": s => `Its receptor is solved, but with a relative inside, not this molecule (PDB ${s.pdb}).`,
  none: () => "No solved structure of it at all, alone or bound.",
};
const molBody = (name, s) => {
  const m = MOLECULES[name]; if (!m) return "";
  const fold = s?.fold ? `<figure class="ffold"><a href="structure.html"><img src="img/fold/${s.pdb}.png" alt="${esc(s.molName)} in red, held by ${esc(s.partnerName)} in blue" width="96" height="96" loading="lazy"></a>
    <figcaption><i class="r"></i>${esc(s.molName)}<br><i class="b"></i>${esc(s.partnerName)}</figcaption></figure>` : "";
  const st = s && STAND[s.standing] ? `<div class="fstruct">${esc(STAND[s.standing](s))} <a href="structure.html">See the structures</a>${fold}</div>` : "";
  return `${m.img ? `<img src="img/mol/${m.img}.png" alt="Structure of ${esc(name)}" width="200" height="200">` : `<div class="noimg">${name === "Klotho" ? "Too large to draw as a structure" : "No single structure"}</div>`}
    <b>${esc(name)}</b>${m.type !== "peptide" ? `<span class="np">Not a single peptide: ${esc(m.type)}</span>` : ""}<span class="kind">${esc(m.kind)}</span>${m.seq ? `<code>${esc(m.seq)}</code>` : ""}<span>${esc(m.status)}</span>${st}
    ${m.link ? `<a href="${m.link}" target="_blank" rel="noopener">${m.link.includes("alphafold") ? "Predicted structure on AlphaFold" : "Structure on PubChem"}</a>` : ""}`;
};

// One floating card for every [data-mol] or [data-claim] trigger, so tables that scroll do not clip it.
export function wireCards(data, root = document) {
  const byId = Object.fromEntries(data.claims.map(c => [c.id, c]));
  const structure = Object.fromEntries((data.structures ?? []).map(s => [s.compound, s]));
  const card = document.createElement("div");
  card.className = "float"; card.hidden = true; card.setAttribute("role", "tooltip");
  document.body.append(card);
  let at = null;
  const show = el => {
    const c = el.dataset.claim && byId[el.dataset.claim];
    const name = el.dataset.mol ?? c?.compound;
    card.innerHTML = (c ? `<p class="fclaim">“${esc(c.claim)}”</p><p class="fverdict"><span class="tag ${c.standing}">${esc(c.verdictText)}</span></p>` : "")
      + `<div class="fmol">${molBody(name, structure[name])}</div>`;
    card.hidden = false; at = el;
    // Beside the trigger where there is room, otherwise above or below it; always inside the window.
    const r = el.getBoundingClientRect(), w = card.offsetWidth, h = card.offsetHeight;
    const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
    let left, top;
    if (r.right + 12 + w < innerWidth - 8 || r.left - 12 - w > 8) {
      left = r.right + 12 + w < innerWidth - 8 ? r.right + 12 : r.left - 12 - w;
      top = clamp(r.top + Math.min(r.height, 120) / 2 - h / 2, 8, innerHeight - h - 8);
    } else {
      left = clamp(r.left + r.width / 2 - w / 2, 8, innerWidth - w - 8);
      top = r.bottom + 10 + h < innerHeight ? r.bottom + 10 : clamp(r.top - h - 10, 8, innerHeight - h - 8);
    }
    card.style.left = `${left + scrollX}px`;
    card.style.top = `${top + scrollY}px`;
  };
  // A short delay lets the pointer cross the gap into the card, to reach its link.
  let timer = 0;
  const hide = () => { clearTimeout(timer); timer = setTimeout(() => { card.hidden = true; at = null; }, 180); };
  const keep = () => clearTimeout(timer);
  // On a touch screen a tap on a drop column selects the claim; a card would only cover the columns.
  let touch = false;
  root.addEventListener("pointerdown", e => { touch = e.pointerType !== "mouse"; }, true);
  const wanted = el => el && !(touch && el.matches(".dcol"));
  let pending = 0;
  root.addEventListener("pointerover", e => {
    if (e.pointerType !== "mouse") return;
    const el = e.target.closest("[data-mol],[data-claim]"); if (!el) return;
    keep(); clearTimeout(pending);
    if (el !== at) pending = setTimeout(() => show(el), card.hidden ? 60 : 220);
  });
  root.addEventListener("pointerout", e => { const el = e.target.closest("[data-mol],[data-claim]"); if (el && !el.contains(e.relatedTarget)) clearTimeout(pending); if (el && !el.contains(e.relatedTarget) && !card.contains(e.relatedTarget)) hide(); });
  card.addEventListener("pointerenter", () => { keep(); clearTimeout(pending); });
  card.addEventListener("pointerleave", hide);
  root.addEventListener("focusin", e => { const el = e.target.closest("[data-mol],[data-claim]"); if (wanted(el)) { keep(); show(el); } });
  root.addEventListener("focusout", e => { if (!card.contains(e.relatedTarget)) hide(); });
  addEventListener("keydown", e => { if (e.key === "Escape") { card.hidden = true; at = null; } });
  addEventListener("scroll", () => { if (at) show(at); }, { passive: true });
}

// The drop: each claim starts at what it promises and falls to what studies in people show.
export const LANDINGS = ["What the claim promises", "A randomised trial in people supports it", "Studies in people, no clear trial of the claim", "Only animal or lab studies", "Tested in people, no benefit"];
const landing = c => ({ rct_supported: 1, human_uncontrolled: 2, contradicted: 4 })[c.verdict] ?? 3;

export function dropHtml(data) {
  const claims = data.claims.filter(c => c.rung)
    .map((c, i) => ({ c, i, to: landing(c) })).sort((a, b) => a.to - b.to || a.i - b.i);
  const rung = id => data.rungs.find(r => r.id === id)?.label ?? id;
  const who = c => c.population === "healthy" ? "healthy" : c.population === "any" ? "" : popLabel(c.population);
  return `<div class="drop" style="--n:${claims.length}">
    <div class="dlevels">${LANDINGS.map((l, i) => `<span style="--y:${i}"><em>${esc(l)}</em></span>`).join("")}</div>
    ${claims.map(({ c, to }, j) => `<button type="button" class="dcol l${to}" data-claim="${c.id}" aria-pressed="false" style="--to:${to};--i:${j};grid-column:${j + 2}">
      <span class="dpromise">${esc(rung(c.rung))}${who(c) ? `<small>${esc(who(c))}</small>` : ""}</span>
      <i class="dtop"></i><i class="dstem"></i><i class="dend"></i>
      <span class="dname">${esc(c.compound)}${c.rung === "keep" ? " (lasting)" : ""}${notPeptide(c.compound) ? `<small>${esc(notPeptide(c.compound))}</small>` : ""}</span></button>`).join("")}
  </div>`;
}

export function wireDrop(data, root, onPick, first = "k06") {
  const mark = id => root.querySelectorAll(".dcol").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.claim === id)));
  root.addEventListener("click", e => { const b = e.target.closest(".dcol"); if (b) { mark(b.dataset.claim); onPick(b.dataset.claim); } });
  mark(first);
  const drop = root.querySelector(".drop");
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) { drop.classList.add("in"); io.disconnect(); } }), { threshold: .35 });
    io.observe(drop);
  } else drop.classList.add("in");
}
