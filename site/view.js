// What the page and the slides both draw: the ladder, the evidence map, an
// evidence card, the biology table, the scoreboard, and the live auditor.
import { auditClaim, compoundsFromCsv, pubmedClient } from "../src/audit.js";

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

export function cardHtml(data, c, { live = false } = {}) {
  const studies = c.studies.map(s =>
    `<span class="study"><b>${esc(s.title)}</b><br>PMID ${esc(s.pmid)}, ${esc(s.year)}, ${esc(s.journal || "")} &middot; ${esc(s.design)} in ${esc(s.population)} &middot; result ${esc(s.direction)} &middot; <b>${s.counted ? "counted" : "read, not counted"}</b></span>`).join("");
  const caveats = c.caveats?.length ? `<ul>${c.caveats.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : "";
  const counts = c.counts && c.counts.all !== undefined
    ? `<p class="counts">${c.counts.all} records mention this compound and this outcome: ${c.counts.human} in people, ${c.counts.humanRct} randomised trials, ${c.counts.animal} animal only.</p>` : "";
  const rung = c.rung ? ` &middot; claims <b style="color:var(--ink)">${esc(data.rungs.find(r => r.id === c.rung)?.label ?? c.rung)}</b>` : "";
  const who = c.population && c.population !== "any" ? ` &middot; in ${esc(c.population === "healthy" ? "healthy people" : c.population)}` : "";
  const queries = live && c.queries
    ? `<p class="q">${Object.entries(c.queries).map(([k, q]) => `${esc(QUERY_LABEL[k] ?? k)}: ${esc(q)}`).join("<br>")}</p>`
    : c.query ? `<p class="q">${esc(c.query)}</p>` : "";
  return `<h4>${esc(c.claim)}</h4>
    <p class="meta">${esc(c.compound ?? "no compound recognised")}${rung}${who}</p>
    <p class="verdict"><span class="tag ${c.standing ?? "unproven"}">${esc(c.verdictText ?? c.verdict)}</span></p>
    <p class="reason">${esc(c.reason)}</p>${counts}${caveats}${studies}${queries}`;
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
    + p.rows.map(r => `<tr><td><b>${esc(r.compound)}</b></td>${p.steps.map(s => `<td class="c">${mark(r[s.id], s.id === "person" ? r.personScope : "")}</td>`).join("")}${notes ? `<td style="color:var(--mid)">${esc(r.note)}</td>` : ""}<td class="from">${esc(r.by)}</td></tr>`).join("")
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
      say(`<b>Read ${card.studies.length} abstracts.</b> ${card.studies.filter(s => s.counted).length} of them count towards this verdict: given to people, in the claimed population, measuring the claimed kind of gain.`);
      detail.innerHTML = cardHtml(data, { ...card, standing: STANDING[card.verdict] ?? "unproven" }, { live: true });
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
