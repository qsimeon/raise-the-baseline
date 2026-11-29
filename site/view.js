// What the page and the slides both draw: the ladder, the evidence map, an
// evidence card, the biology table, the scoreboard, and the live auditor.
import { auditClaim, compoundsFromCsv, pubmedClient, RUNGS } from "../src/audit.js";

export const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const HIGH = new Set(["learn", "keep", "transfer"]);
const STANDING = { rct_supported: "supported", contradicted: "failed", not_a_factual_claim: "uncheckable" };

export const loadData = async () => (await fetch("data.json")).json();

export function ladderHtml(data) {
  return [...data.rungs].reverse().map(r =>
    `<div class="rung${HIGH.has(r.id) ? " high" : ""}"><b>${esc(r.label)}</b><span>${esc(r.text)}</span></div>`).join("");
}

// Evidence map: claimed gain down the side, strength of evidence in people across the top.
export function mapHtml(data) {
  const tierIds = data.tiers.map(t => t.id);
  const cell = (rungId, tierId) => data.claims.filter(c => (c.rung ?? "none") === rungId && c.tier === tierId);
  const chip = c => `<button class="chip ${c.standing}" data-claim="${c.id}" aria-pressed="false"><span class="dot"></span>${esc(c.compound)}</button>`;
  const rows = [...data.rungs].reverse().map(r => {
    const cells = tierIds.map(t => cell(r.id, t));
    const empty = cells.every(c => !c.length);
    return `<tr class="${empty ? "empty" : ""}"><td class="rung-label">${esc(r.label)}</td>` +
      (empty ? `<td colspan="${tierIds.length}">no claim asserted this</td>`
        : cells.map(cs => `<td>${cs.map(chip).join("")}</td>`).join("")) + "</tr>";
  }).join("");
  const unnamed = cell("none", "none").length
    ? `<tr><td class="rung-label">No gain named</td>${tierIds.map(t => `<td>${cell("none", t).map(chip).join("")}</td>`).join("")}</tr>` : "";
  return `<div class="scroller"><table><thead><tr><th>Claimed gain</th>${data.tiers.map(t => `<th>${esc(t.label)}</th>`).join("")}</tr></thead>` +
    `<tbody>${rows}${unnamed}</tbody></table></div><div class="mobile">${data.claims.map(chip).join("")}</div>`;
}

export const LEGEND = `
  <span><i style="background:var(--good)"></i>supported in people</span>
  <span><i style="background:var(--bad)"></i>tested in people and failed</span>
  <span><i style="background:#c9ced8"></i>not established in people</span>
  <span><i style="background:transparent;border:1px dashed var(--faint)"></i>too vague to check</span>`;

const QUERY_LABEL = { humanRct: "randomised trials in people", human: "studies in people",
  humanAnyPopulation: "people, any population", animal: "animal studies", all: "every record",
  russian: "Russian-language records" };

const pubmed = pmid => `<a href="https://pubmed.ncbi.nlm.nih.gov/${esc(pmid)}/" target="_blank" rel="noopener">PMID ${esc(pmid)}</a>`;
const popLabel = p => ({ alzheimer: "Alzheimer's", adhd: "ADHD", hiv: "HIV" })[p] ?? p;
const whoLabel = c => c.population === "healthy" ? "healthy people" : c.population && c.population !== "any" ? `people with ${popLabel(c.population)}` : "people";
const studyLine = s => `<span class="study${s.counted ? "" : " out"}"><b>${esc(s.title)}</b><br>${pubmed(s.pmid)}, ${esc(s.year)}, ${esc(s.journal || "")} &middot; ${esc(s.design)} in ${esc(s.population)} &middot; result ${esc(s.direction)}${s.counted ? " &middot; <b>counted</b>" : s.why ? ` &middot; not counted: ${esc(s.why)}` : ""}</span>`;

export function cardHtml(data, c, { live = false } = {}) {
  const kept = c.studies.filter(s => s.counted), out = c.studies.filter(s => !s.counted);
  const studies = kept.map(studyLine).join("")
    + (out.length ? `<details class="more"><summary>${out.length} more read, not counted, and why</summary>${out.map(studyLine).join("")}</details>` : "");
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

// Follow one claim through the auditor, step by step, on its real data.
const WALK = [
  ["Claim", "A sentence as it is sold. Three things in it decide everything after: the compound, the gain it promises, and who it is for."],
  ["Promise", "The gain sets the rung. A study only counts if it measured that rung or higher, in the same kind of people."],
  ["Search", "Every record that names the compound and the gain, then narrowed to people, to the claimed group, and to randomised trials."],
  ["Read", "For each paper it pulled, the auditor reads the results sentences about the claimed gain and marks what they found."],
  ["Keep", "A paper counts only if the compound was given, to the claimed group, measuring the claimed gain. Each one thrown out says why."],
  ["Verdict", "Counted trials decide it. One trial with a benefit does not outvote two that found none."],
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
      <span class="t"><span title="${esc(s.title)}">${esc(s.title)}</span><small>${esc(s.year)} &middot; ${esc(s.design)} &middot; ${pubmed(s.pmid)}</small><em class="why">${s.counted ? "kept" : `thrown out: ${esc(s.why ?? "does not match")}`}</em></span></li>`).join("");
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
      ${c.query ? `<details class="more"><summary>The search in people, as sent to PubMed</summary><p class="q">${esc(c.query)}</p></details>` : ""}</div>
    <div class="wpane wlistpane" data-pane="3 4"><p class="wsum"><span class="s3">${c.studies.length} abstracts read.</span><span class="s4">${kept} kept, ${c.studies.length - kept} thrown out.</span></p>${list}</div>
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

// Clicking a chip on the map shows that claim's card.
export function wireMap(data, mapEl, detailEl, first) {
  const byId = Object.fromEntries(data.claims.map(c => [c.id, c]));
  const select = id => {
    mapEl.querySelectorAll(".chip").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.claim === id)));
    detailEl.innerHTML = cardHtml(data, byId[id]);
  };
  mapEl.addEventListener("click", e => { const b = e.target.closest(".chip"); if (b) select(b.dataset.claim); });
  // Open on the strongest result: a claim supported by a trial in healthy people.
  select(first ?? (data.claims.find(c => c.standing === "supported" && c.tier === "healthy")
    ?? data.claims.find(c => c.standing === "supported") ?? data.claims[0]).id);
}

const mark = (v, scope = "") => ({ yes: '<span class="y">yes</span>', no: '<span class="n">no</span>', failed: '<span class="n">failed</span>',
  partly: '<span class="pp">partly</span>', unclear: '<span class="pp">unclear</span>', "not shown": '<span class="u">not shown</span>' }[v]
  ?? '<span class="u">unknown</span>') + (scope ? ` <small class="u">${esc(scope)}</small>` : "");

export function plausHtml(p, { notes = true } = {}) {
  return `<div class="scroller"><table class="plain"><thead><tr><th>Compound</th>${p.steps.map(s => `<th title="${esc(s.ask)}">${esc(s.label)}</th>`).join("")}${notes ? "<th>Note</th>" : ""}<th>From</th></tr></thead><tbody>`
    + p.rows.map(r => `<tr><td><b>${esc(r.compound)}</b></td>${p.steps.map(s => `<td class="c">${mark(r[s.id], s.id === "person" ? r.personScope : "")}</td>`).join("")}${notes ? `<td style="color:var(--mid)">${esc(r.note)}</td>` : ""}<td class="from">${esc(r.by)}${notes && r.sources?.length ? `<br>${r.sources.map(id => `<a href="https://pubmed.ncbi.nlm.nih.gov/${esc(id)}/" target="_blank" rel="noopener">${esc(id)}</a>`).join(" ")}` : ""}</td></tr>`).join("")
    + `</tbody></table></div>`;
}

export function scoreHtml(g) {
  const groups = Object.entries(g.controls.byGroup).map(([group, c]) => `${c.right} of ${c.total} ${group.replace(/_/g, " ")}`).join(", ");
  return `
  <div><b>${g.agree}/${g.total}</b><span>agree with the organisers' labels</span></div>
  <div><b>${g.macroF1.toFixed(2)}</b><span>macro F1 reading abstracts, against ${g.countingMacroF1.toFixed(2)} from record counts alone and ${g.constantMacroF1.toFixed(2)} for always answering &ldquo;${esc(g.constantAnswer)}&rdquo;</span></div>
  <div><b>${g.controls.right}/${g.controls.total}</b><span>control claims, where the answer is known: ${esc(groups)}</span></div>`;
}

export function disagreeHtml(g) {
  return g.items.filter(i => !i.agree).map(i => {
    const s = i.studies[0];
    const cite = !s ? " We found nothing to cite."
      : s.counted ? ` The record our answer rests on: PMID ${esc(s.pmid)}, ${esc(s.title)}`
      : ` Nothing we read counted towards the claim. The closest record: PMID ${esc(s.pmid)}, ${esc(s.title)}`;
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

// The live auditor: one run at a time, cancellable, with a time limit.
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
      say(card.studies.length ? `<b>Read ${card.studies.length} abstracts.</b> ${card.studies.filter(s => s.counted).length} of them count. Click the steps to see how it got there.`
        : canWalk(card) ? "<b>No paper in people matched.</b> Click the steps to see the searches." : "");
      const shown = { ...card, standing: STANDING[card.verdict] ?? "unproven", query: card.queries?.human ?? "" };
      detail.classList.toggle("detail", !canWalk(shown));
      if (canWalk(shown)) { detail.innerHTML = walkHtml(data, shown); wireWalk(detail, 5); }
      else detail.innerHTML = cardHtml(data, shown, { live: true });
      detail.hidden = false;
    } catch (err) {
      say(err.name === "AbortError" ? "Stopped. Nothing was read, so there is no verdict."
        : `PubMed did not answer: ${esc(err.message)}. Try again in a moment.`);
    } finally {
      clearTimeout(limit);
      if (run === mine) { run = null; runBtn.textContent = "Audit"; }
      if (queued) { queued = false; form.requestSubmit(); }
    }
  });
}
