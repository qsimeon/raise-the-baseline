// Claim auditor: one claim in, one evidence card out.
// Runs in the browser (the demo page) and in Bun (the CLI and tests).
// Retrieval is deterministic PubMed search. Reading is keyword rules, so every
// card says what it searched and which abstracts it read.

export const VERDICTS = [
  "rct_supported", "human_uncontrolled", "animal_only",
  "contradicted", "no_evidence_found", "not_a_factual_claim",
];

export const VERDICT_TEXT = {
  rct_supported: "A randomised trial in people supports it",
  human_uncontrolled: "Human data exists, without a control group",
  animal_only: "Only animal or lab studies",
  contradicted: "Human trials tested it and found no effect",
  no_evidence_found: "No study found",
  not_a_factual_claim: "Too vague to check",
};

// The ladder: what kind of gain a study actually measured, lowest first.
export const RUNGS = [
  { id: "signal", label: "Signal", text: "a scan or blood marker changes",
    claim: /\b(bdnf|neuroplastic\w*|neurogenesis|brain health|neuroprotect\w*)\b/,
    study: /\b(fmri|connectivity|bdnf|eeg|biomarker\w*|neurotrophi\w*|gene expression)\b/ },
  { id: "alert", label: "Alert", text: "feel awake and sharp",
    claim: /\b(fatigue|tired\w*|energy|awake|alert\w*|wakeful\w*|sleep\w*)\b/,
    study: /\b(alertness|wakefulness|sleepiness|fatigue|vigilance|sleep deprivation)\b/ },
  { id: "perform", label: "Perform", text: "score higher on a task you already know",
    claim: /\b(focus|attention|sharp\w*|cognit\w*|smarter|iq|clarity|nootropic|brain power|mental performance)\b/,
    study: /\b(attention|reaction time|working memory|cognitive (function|performance)|mmse|adas-cog|cdr-sb|stroop)\b/ },
  { id: "learn", label: "Learn", text: "master something new, faster",
    claim: /\b(learn\w*|memory|remember\w*|recall|study\w*)\b/,
    study: /\b(learning|recall|declarative memory|verbal memory|episodic memory|maze|novel object|word lists?)\b|(?<!working )\bmemory\b/ },
  { id: "keep", label: "Keep", text: "still have it weeks later, off the drug",
    claim: /\b(retain\w*|retention|lasting|long[- ]term|permanent\w*)\b/,
    study: /\b(memory retention|retention (test|interval)|retained (after|at)|washout|treatment-free|after (the )?(end|cessation|discontinuation|withdrawal) of (treatment|administration|dosing|the drug)|after (treatment|dosing) (ended|stopped|was stopped))\b/ },
  { id: "transfer", label: "Transfer", text: "solve problems you have never seen",
    claim: /\b(transfer|problem[- ]solving|creativ\w*|reasoning|intelligen\w*|genius)\b/,
    study: /\b(transfer|generali[sz]\w*|novel problems?|fluid intelligence)\b/ },
];

const SEARCH_TERMS = {
  signal: ["fmri", "connectivity", "bdnf", "neurotrophic", "eeg"],
  alert: ["alertness", "wakefulness", "sleepiness", "fatigue", "vigilance", "sleep deprivation"],
  perform: ["cognition", "cognitive", "attention", "working memory", "reaction time"],
  learn: ["memory", "learning", "recall"],
  keep: ["retention", "memory", "follow-up"],
  transfer: ["transfer", "reasoning", "problem solving"],
};

// Conditions a claim can be about. A claim about a condition is searched in that condition.
const CONDITIONS = [
  ["alzheimer", /alzheimer/, '(alzheimer*[tiab])'],
  ["dementia", /dementia/, '(dementia[tiab])'],
  ["cognitive impairment", /cognitive impairment|\bmci\b/, '("cognitive impairment"[tiab])'],
  ["stroke", /stroke/, '(stroke[tiab])'],
  ["brain injury", /brain injury|\btbi\b|concussion/, '("brain injury"[tiab] OR concussion[tiab])'],
  ["adhd", /adhd|attention deficit/, '(adhd[tiab] OR "attention deficit"[tiab])'],
  ["depression", /depress/, '(depress*[tiab])'],
  ["anxiety", /anxiety|anxious/, '(anxiety[tiab])'],
  ["narcolepsy", /narcolepsy/, '(narcolepsy[tiab])'],
  ["sleep loss", /sleep loss|sleep deprivation|sleep-deprived|without sleep/, '("sleep deprivation"[tiab] OR "sleep loss"[tiab] OR "sleep deprived"[tiab])'],
  ["obesity", /obesity|overweight/, '(obesity[tiab] OR overweight[tiab])'],
  ["diabetes", /diabet/, '(diabet*[tiab])'],
  ["hiv", /\bhiv\b/, '(hiv[tiab])'],
];

const SAFETY_CLAIM = /\b(safe|safety|harm\w*|side effects?|toxic\w*|adverse|tolerated|dangerous)\b/;
const SAFETY_TERMS = ["adverse", "safety", "side effect", "toxicity", "tolerability", "case report", "poisoning"];

const VAGUE = /\b(supports?|overall|wellness|vitality|optimi[sz]e\w*)\b/;
const HEALTHY_CLAIM = /\b(healthy|normal|everyone|anyone)\b/;
const STOP = new Set(("a an and are as at be been by can could for from has have in into is it its of on or " +
  "than that the their this to was were will with without who people humans human adults adult patients " +
  "healthy produces produce clinically meaningful significant significantly causes caused naturally occurring " +
  "found used using users use improves improve speeds speed").split(" "));

const NEGATIVE = /\b(no (statistically )?significant|no (clinically )?meaningful|no (effect|difference|benefit|improvement)|did not (significantly )?(improve|differ|slow|reduce|change|affect|show)|not efficacious|was not (effective|efficacious)|were not (effective|different)|failed to|no evidence of)\b/;
const SIDE_NOTE = /\b(adverse|side effects?|safety|tolerab\w*|blood glucose|plasma (insulin|glucose)|baseline|fatalit\w*)\b/;
const POSITIVE = /\b(significantly (improved|enhanced|increased|reduced|decreased|better|higher|lower)|improved|improves|improvement in|enhanced|enhances|beneficial effect|was effective|were effective|reversed|rescued|restored)\b/;

export function findCompound(text, compounds) {
  const t = text.toLowerCase();
  let best = null;
  for (const c of compounds) {
    for (const name of [c.name, ...(c.aliases || [])]) {
      const n = name.toLowerCase().trim();
      if (n.length > 2 && t.includes(n) && (!best || n.length > best.hit.length)) best = { compound: c, hit: n };
    }
  }
  return best && best.compound;
}

// Highest rung a piece of text mentions, using either the claim or the study patterns.
export function rungOf(text, kind = "claim") {
  const t = text.toLowerCase();
  let found = null;
  for (const r of RUNGS) if (r[kind].test(t)) found = r.id;
  return found;
}

export function parseClaim(text, compounds, compoundName) {
  const compound = compoundName
    ? compounds.find(c => c.name.toLowerCase() === compoundName.toLowerCase()) || { name: compoundName, aliases: [], query: compoundName }
    : findCompound(text, compounds);
  const lower = text.toLowerCase();
  const rung = rungOf(lower, "claim");
  const vague = VAGUE.test(lower) && !rung;
  const condition = CONDITIONS.find(([, re]) => re.test(lower));
  const population = condition ? condition[0] : HEALTHY_CLAIM.test(lower) ? "healthy" : "any";
  // A disease claim is usually measured on clinical scales, so search those words too.
  const clinical = ["cognition", "cognitive", "decline", "progression", "dementia rating"];
  // Safety claims are written in words papers do not use ("safe", "harm").
  const safety = SAFETY_CLAIM.test(lower);
  const terms = rung ? [...new Set([...SEARCH_TERMS[rung], ...(condition ? clinical : [])])]
    : safety ? SAFETY_TERMS : keywords(lower, compound, condition);
  return { text, compound, rung, population, vague, terms, conditionQuery: condition ? condition[2] : "" };
}

function keywords(lower, compound, condition) {
  const names = compound ? [compound.name, ...(compound.aliases || [])].join(" ").toLowerCase() : "";
  return [...new Set(lower.replace(/[^a-z0-9\- ]/g, " ").split(/\s+/)
    .filter(w => w.length > 3 && !STOP.has(w) && !names.includes(w) && !(condition && condition[1].test(w))))].slice(0, 6);
}

export function buildQueries(parsed) {
  const c = `(${parsed.compound.query})`;
  const o = parsed.terms.length ? ` AND (${parsed.terms.map(w => `"${w}"[tiab]`).join(" OR ")})` : "";
  const pop = parsed.population === "healthy" ? ' AND ("healthy volunteers"[mh] OR healthy[tiab])' : "";
  const base = c + o + (parsed.conditionQuery ? ` AND ${parsed.conditionQuery}` : "");
  // Reviews, editorials and letters talk about people without studying any.
  const primary = " NOT (review[pt] OR systematic review[pt] OR editorial[pt] OR comment[pt] OR letter[pt] OR news[pt])";
  return {
    humanRct: `${base} AND humans[mh] AND randomized controlled trial[pt]${pop}`,
    human: `${base} AND humans[mh]${primary}${pop}`,
    humanAnyPopulation: `${base} AND humans[mh]${primary}`,
    animal: `${base} AND animals[mh] NOT humans[mh]`,
    all: base,
    russian: `${base} AND russian[la]`,
  };
}

const strip = s => s.replace(/<[^>]+>/g, "").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&").trim();

export function parsePubmedXml(xml) {
  return xml.split(/<PubmedArticle>/).slice(1).map(art => {
    const one = re => { const m = art.match(re); return m ? strip(m[1]) : ""; };
    const all = re => [...art.matchAll(re)].map(m => strip(m[1]));
    return {
      pmid: one(/<PMID[^>]*>(\d+)<\/PMID>/),
      title: one(/<ArticleTitle>([\s\S]*?)<\/ArticleTitle>/),
      abstract: all(/<AbstractText[^>]*>([\s\S]*?)<\/AbstractText>/g).join(" "),
      year: one(/<PubDate>[\s\S]*?<Year>(\d{4})<\/Year>/) || one(/<PubDate>[\s\S]*?<MedlineDate>(\d{4})/),
      journal: one(/<ISOAbbreviation>([\s\S]*?)<\/ISOAbbreviation>/),
      language: one(/<Language>(\w+)<\/Language>/),
      pubTypes: all(/<PublicationType[^>]*>([\s\S]*?)<\/PublicationType>/g),
      mesh: all(/<DescriptorName[^>]*>([\s\S]*?)<\/DescriptorName>/g),
    };
  });
}

const escapeRe = t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const ANIMAL_TITLE = /\b(mice|mouse|murine|rats?|rodents?|monkeys?|non-?human primates?|macaques?|zebrafish|in vitro|cell lines?)\b/;

// Was the compound the treatment, or only something measured or blocked?
export function isTreatment(title, compound) {
  if (!compound) return false;
  const t = title.toLowerCase();
  const hit = [compound.name, ...(compound.aliases || [])].map(n => n.toLowerCase()).filter(n => n.length > 2)
    .sort((a, b) => b.length - a.length).find(n => t.includes(n));
  if (!hit) return false;
  const n = escapeRe(hit);
  const measured = new RegExp(`(serum|plasma|circulating|csf|cerebrospinal|blood|levels? of|concentrations? of|associated with|predicts?|via|through|induc\\w*|upregulat\\w*|restor\\w*|elevat\\w*|increas\\w*|decreas\\w*|reduc\\w*|lower\\w*|rais\\w*)\\W+(\\S+\\W+){0,2}${n}|${n}\\W+(\\S+\\W+){0,2}(levels?|concentrations?|polymorphisms?|genes?|genotypes?|expression|deficiency|signaling)`);
  const blocked = new RegExp(`${n}[\\w\\s-]{0,25}(antagonists?|blockers?|agonists?)`);
  return !measured.test(t) && !blocked.test(t);
}

export function describeStudy(rec, compound = null) {
  const text = `${rec.title} ${rec.abstract}`.toLowerCase();
  // A study tagged both Humans and Animals, or one done in cultured cells, is not
  // evidence in people. Human tissue in a dish is still a dish.
  const inVitro = rec.mesh.includes("Cells, Cultured") || rec.mesh.includes("In Vitro Techniques")
    || /\b(in vitro|cell culture|cultured (cells|fibroblasts)|explants?)\b/.test(text);
  const human = rec.mesh.includes("Humans") && !rec.mesh.includes("Animals")
    && !inVitro && !ANIMAL_TITLE.test(rec.title.toLowerCase());
  const rct = rec.pubTypes.includes("Randomized Controlled Trial");
  const review = rec.pubTypes.some(p => /Review|Meta-Analysis/.test(p));
  const design = rct ? "randomised trial" : review ? "review" : human ? "human study" : rec.mesh.includes("Animals") ? "animal study" : "other";
  const population = !human ? "animals"
    : rec.mesh.includes("Healthy Volunteers") || /\bhealthy\b/.test(rec.title.toLowerCase())
      || /\bhealthy (volunteers|participants|subjects|adults|men|women|young|individuals|people|humans)\b/.test(text)
      ? "healthy people" : "patients";
  // Read the second half of the abstract (results and conclusions), skipping
  // sentences about safety or blood levels, where "did not differ" is good news.
  const tail = rec.abstract.slice(Math.floor(rec.abstract.length * 0.55)).toLowerCase()
    .split(/(?<=[.;])\s+/).filter(sentence => !SIDE_NOTE.test(sentence)).join(" ");
  const neg = NEGATIVE.test(tail), pos = POSITIVE.test(tail.replace(NEGATIVE, ""));
  const direction = neg && !pos ? "no effect" : pos && !neg ? "positive" : neg && pos ? "mixed" : "unclear";
  return { pmid: rec.pmid, year: rec.year, title: rec.title, journal: rec.journal, language: rec.language,
    design, population, direction, rung: rungOf(text, "study"), hasAbstract: rec.abstract.length > 0,
    treatment: isTreatment(rec.title, compound), inVitro, text };
}

const rungIndex = id => RUNGS.findIndex(r => r.id === id);

const isCondition = population => population !== "healthy" && population !== "any";

// Does this study measure what the claim is about? Checked when reading, so a
// widened search cannot slip in a study of the same compound on another outcome.
const stem = word => { const w = word.toLowerCase().replace(/(ies|ing|ed|es|s)$/, ""); return w.length >= 4 ? w : word.toLowerCase(); };

export function mentionsOutcome(parsed, study) {
  const want = parsed.widenedFrom || parsed.terms;
  if (!want || !want.length) return true;
  return want.some(term => term.includes(" ") ? study.text.includes(term.toLowerCase())
    : study.text.includes(stem(term)));
}

// The studies that can speak to this claim: people, given this compound, in the
// claimed population, measuring the claimed kind of gain or higher. A claim about
// a disease is about slowing or repairing it, so any cognitive measure counts there.
export function relevantStudies(parsed, studies) {
  const rungOk = s => !parsed.rung || (isCondition(parsed.population)
    ? s.rung !== null : rungIndex(s.rung) >= rungIndex(parsed.rung));
  return studies.filter(s => s.population !== "animals" && s.design !== "review" && s.treatment
    && (parsed.population !== "healthy" || s.population === "healthy people")
    && rungOk(s) && mentionsOutcome(parsed, s));
}

export const TIERS = [
  { id: "none", label: "No study" },
  { id: "animals", label: "Animals" },
  { id: "people", label: "People, no control" },
  { id: "patients", label: "Trials in patients" },
  { id: "healthy", label: "Trials in healthy people" },
];

// The strongest kind of evidence that actually speaks to this claim.
export function evidenceTier(parsed, counts, studies) {
  const relevant = relevantStudies(parsed, studies);
  const trials = relevant.filter(s => s.design === "randomised trial");
  if (trials.some(s => s.population === "healthy people")) return "healthy";
  if (trials.length) return "patients";
  if (relevant.length) return "people";
  if ((counts.animal ?? 0) > 0) return "animals";
  return "none";
}

// Pure decision: counts and read studies in, verdict and reasons out.
export function decideVerdict(parsed, counts, studies) {
  if (parsed.vague) return { verdict: "not_a_factual_claim", reason: "The claim names no measurable outcome." };
  if (!parsed.compound) return { verdict: "no_evidence_found", reason: "No known compound named in the claim." };
  const relevant = relevantStudies(parsed, studies);
  const trials = relevant.filter(s => s.design === "randomised trial");
  const pos = trials.filter(s => s.direction === "positive" || s.direction === "mixed").length;
  const neg = trials.filter(s => s.direction === "no effect").length;
  if (pos > neg) return { verdict: "rct_supported", reason: `${pos} of ${trials.length} matching trials report a benefit, ${neg} found none.` };
  if (neg > 0 && pos === neg) return { verdict: "contradicted", mixed: true, reason: `Trials disagree: ${neg} found no effect and ${pos} report a benefit, so the claim is not established.` };
  if (neg > 0) return { verdict: "contradicted", reason: `${neg} of ${trials.length} matching trials found no effect, ${pos} report a benefit.` };
  if (relevant.length) return { verdict: "human_uncontrolled", reason: `${relevant.length} human studies match, none a randomised trial with a clear result.` };
  if (counts.animal > 0) return { verdict: "animal_only", reason: `${counts.animal} animal records. No human study read tested this compound on this outcome.` };
  return { verdict: "no_evidence_found", reason: "Nothing matched the compound and the outcome." };
}

export function caveats(parsed, counts, studies) {
  const out = [];
  if (parsed.population === "healthy" && counts.humanAnyPopulation > counts.human)
    out.push(`${counts.humanAnyPopulation - counts.human} human records are in patients. The claim is about healthy people.`);
  if (counts.all > 0 && counts.russian / counts.all >= 0.2)
    out.push(`${counts.russian} of ${counts.all} matching records are in Russian, so English abstracts may be missing.`);
  const unclear = relevantStudies(parsed, studies).filter(s => s.design === "randomised trial" && s.direction === "unclear").length;
  if (unclear) out.push(`${unclear} matching trials state no clear result in the abstract. Read them before trusting this verdict.`);
  const offTarget = studies.filter(s => s.population !== "animals" && s.design !== "review" && !s.treatment).length;
  if (offTarget) out.push(`${offTarget} human records only measured or blocked ${parsed.compound.name}, so they do not count.`);
  const claimed = rungIndex(parsed.rung);
  const reached = Math.max(-1, ...studies.filter(s => s.population !== "animals" && s.treatment).map(s => rungIndex(s.rung)));
  if (claimed >= 0 && reached < claimed)
    out.push(reached < 0 ? `No human study read measured the claimed gain (${RUNGS[claimed].label}).`
      : `Human studies reach ${RUNGS[reached].label}. The claim is ${RUNGS[claimed].label}.`);
  return out;
}

const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/";
const pause = ms => new Promise(r => setTimeout(r, ms));

export function pubmedClient(fetchFn = fetch, gapMs = 400) {
  let last = 0;
  async function get(path, params) {
    const wait = last + gapMs - Date.now();
    if (wait > 0) await pause(wait);
    const url = `${EUTILS}${path}?${new URLSearchParams({ db: "pubmed", ...params })}`;
    // PubMed allows about three requests a second without a key; back off when it says slow down.
    for (let attempt = 0; ; attempt++) {
      last = Date.now();
      const res = await fetchFn(url);
      if (res.ok) return res;
      if (res.status !== 429 || attempt === 4) throw new Error(`PubMed ${res.status}`);
      await pause(1000 * 2 ** attempt);
    }
  }
  return {
    async search(term, retmax = 0) {
      const d = await (await get("esearch.fcgi", { term, retmode: "json", retmax: String(retmax), sort: "relevance" })).json();
      return { count: Number(d.esearchresult.count), ids: d.esearchresult.idlist };
    },
    async fetch(ids) {
      if (!ids.length) return [];
      return parsePubmedXml(await (await get("efetch.fcgi", { id: ids.join(","), retmode: "xml" })).text());
    },
  };
}

export async function auditClaim(text, { compounds, compoundName, client = pubmedClient(), read = 8 } = {}) {
  let parsed = parseClaim(text, compounds, compoundName);
  if (parsed.vague || !parsed.compound) {
    const d = decideVerdict(parsed, {}, []);
    return { claim: text, compound: parsed.compound?.name || null, rung: parsed.rung, population: parsed.population,
      ...d, verdictText: VERDICT_TEXT[d.verdict], tier: "none", counts: {}, studies: [], caveats: [], queries: {} };
  }
  async function run(queries) {
    const counts = {}, ids = {};
    for (const [k, term] of Object.entries(queries)) {
      const want = k === "humanRct" || k === "human" ? read : 0;
      const r = await client.search(term, want);
      counts[k] = r.count; ids[k] = r.ids;
    }
    return { counts, ids };
  }
  let q = buildQueries(parsed);
  let { counts, ids } = await run(q);
  // A claim can use words no paper uses. If the outcome words found nothing in
  // people, search the compound alone and let the reading stage sort it out.
  let widened = false;
  if (counts.human === 0 && counts.humanRct === 0 && parsed.terms.length) {
    widened = true;
    parsed = { ...parsed, terms: [], widenedFrom: parsed.terms };
    q = buildQueries(parsed);
    ({ counts, ids } = await run(q));
  }
  const toRead = [...new Set([...(ids.humanRct || []), ...(ids.human || [])])].slice(0, read * 2);
  const studies = (await client.fetch(toRead)).map(r => describeStudy(r, parsed.compound));
  const d = decideVerdict(parsed, counts, studies);
  const notes = caveats(parsed, counts, studies);
  if (widened) notes.unshift(`No human record mentioned ${parsed.widenedFrom.join(", ")}, so the search widened to every human study of ${parsed.compound.name}.`);
  return { claim: text, compound: parsed.compound.name, rung: parsed.rung, population: parsed.population,
    ...d, verdictText: VERDICT_TEXT[d.verdict], tier: evidenceTier(parsed, counts, studies), counts, studies, caveats: notes, queries: q, widened };
}

export function parseCsv(text) {
  const rows = []; let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (ch !== "\r") cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter(r => r.some(c => c !== ""));
  return body.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

export function compoundsFromCsv(text) {
  return parseCsv(text).map(r => ({
    name: r.name, aliases: (r.aliases || "").split(";").map(s => s.trim()).filter(Boolean),
    query: r.pubmed_query || r.name,
  }));
}
