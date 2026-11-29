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
    study: /\b(learning|recall|declarative memory|verbal memory|memory|maze|novel object)\b/ },
  { id: "keep", label: "Keep", text: "still have it weeks later, off the drug",
    claim: /\b(retain\w*|retention|lasting|long[- ]term|permanent\w*)\b/,
    study: /\b(retention|after (treatment|discontinuation|washout)|washout|follow-up)\b/ },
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

const VAGUE = /\b(supports?|overall|wellness|vitality|optimi[sz]e\w*)\b/;
const HEALTHY_CLAIM = /\b(healthy|normal|everyone|anyone)\b/;
const STOP = new Set(("a an and are as at be been by can could for from has have in into is it its of on or " +
  "than that the their this to was were will with without who people humans human adults adult patients " +
  "healthy produces produce clinically meaningful significant significantly causes caused naturally occurring " +
  "found used using users use improves improve speeds speed").split(" "));

const NEGATIVE = /\b(no (statistically )?significant|no (clinically )?meaningful|no (effect|difference|benefit|improvement)|did not (significantly )?(improve|differ|slow|reduce|change|affect|show)|not efficacious|was not (effective|efficacious)|were not (effective|different)|failed to|no evidence of)\b/;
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
  const population = HEALTHY_CLAIM.test(lower) ? "healthy" : "any";
  let terms = rung ? SEARCH_TERMS[rung] : keywords(lower, compound);
  return { text, compound, rung, population, vague, terms };
}

function keywords(lower, compound) {
  const names = compound ? [compound.name, ...(compound.aliases || [])].join(" ").toLowerCase() : "";
  return [...new Set(lower.replace(/[^a-z0-9\- ]/g, " ").split(/\s+/)
    .filter(w => w.length > 3 && !STOP.has(w) && !names.includes(w)))].slice(0, 6);
}

export function buildQueries(parsed) {
  const c = `(${parsed.compound.query})`;
  const o = parsed.terms.length ? ` AND (${parsed.terms.map(w => `"${w}"[tiab]`).join(" OR ")})` : "";
  const pop = parsed.population === "healthy" ? ' AND ("healthy volunteers"[mh] OR healthy[tiab])' : "";
  const base = c + o;
  return {
    humanRct: `${base} AND humans[mh] AND randomized controlled trial[pt]${pop}`,
    human: `${base} AND humans[mh]${pop}`,
    humanAnyPopulation: `${base} AND humans[mh]`,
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

export function describeStudy(rec) {
  const text = `${rec.title} ${rec.abstract}`.toLowerCase();
  const human = rec.mesh.includes("Humans");
  const rct = rec.pubTypes.includes("Randomized Controlled Trial");
  const review = rec.pubTypes.some(p => /Review|Meta-Analysis/.test(p));
  const design = rct ? "randomised trial" : review ? "review" : human ? "human study" : rec.mesh.includes("Animals") ? "animal study" : "other";
  const population = !human ? "animals"
    : rec.mesh.includes("Healthy Volunteers") || /\bhealthy\b/.test(text) ? "healthy people" : "patients";
  const tail = rec.abstract.slice(Math.floor(rec.abstract.length * 0.55)).toLowerCase();
  const neg = NEGATIVE.test(tail), pos = POSITIVE.test(tail.replace(NEGATIVE, ""));
  const direction = neg && !pos ? "no effect" : pos && !neg ? "positive" : neg && pos ? "mixed" : "unclear";
  return { pmid: rec.pmid, year: rec.year, title: rec.title, journal: rec.journal, language: rec.language,
    design, population, direction, rung: rungOf(text, "study"), hasAbstract: rec.abstract.length > 0 };
}

// Pure decision: counts and read studies in, verdict and reasons out.
export function decideVerdict(parsed, counts, studies) {
  if (parsed.vague) return { verdict: "not_a_factual_claim", reason: "The claim names no measurable outcome." };
  if (!parsed.compound) return { verdict: "no_evidence_found", reason: "No known compound named in the claim." };
  const trials = studies.filter(s => s.design === "randomised trial" && s.population !== "animals"
    && (parsed.population !== "healthy" || s.population === "healthy people"));
  const pos = trials.filter(s => s.direction === "positive" || s.direction === "mixed").length;
  const neg = trials.filter(s => s.direction === "no effect").length;
  if (counts.humanRct > 0 && trials.length > 0) {
    if (pos > 0) return { verdict: "rct_supported", reason: `${pos} of ${trials.length} trials read report a benefit.` };
    if (neg > 0) return { verdict: "contradicted", reason: `${neg} of ${trials.length} trials read found no effect.` };
    return { verdict: "rct_supported", reason: "Trials exist but their abstracts do not state a direction. Read them." };
  }
  if (counts.human > 0) return { verdict: "human_uncontrolled", reason: `${counts.human} human records, none a randomised trial that matches.` };
  if (counts.animal > 0) return { verdict: "animal_only", reason: `${counts.animal} animal records and no matching human record.` };
  return { verdict: "no_evidence_found", reason: "Nothing matched the compound and the outcome." };
}

export function caveats(parsed, counts, studies) {
  const out = [];
  if (parsed.population === "healthy" && counts.humanAnyPopulation > counts.human)
    out.push(`${counts.humanAnyPopulation - counts.human} human records are in patients. The claim is about healthy people.`);
  if (counts.all > 0 && counts.russian / counts.all >= 0.2)
    out.push(`${counts.russian} of ${counts.all} matching records are in Russian, so English abstracts may be missing.`);
  const claimed = RUNGS.findIndex(r => r.id === parsed.rung);
  const reached = Math.max(-1, ...studies.filter(s => s.population !== "animals").map(s => RUNGS.findIndex(r => r.id === s.rung)));
  if (claimed >= 0 && reached < claimed)
    out.push(reached < 0 ? `No human study read measured the claimed gain (${RUNGS[claimed].label}).`
      : `Human studies reach ${RUNGS[reached].label}. The claim is ${RUNGS[claimed].label}.`);
  return out;
}

const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/";
const pause = ms => new Promise(r => setTimeout(r, ms));

export function pubmedClient(fetchFn = fetch, gapMs = 360) {
  let last = 0;
  async function get(path, params) {
    const wait = last + gapMs - Date.now();
    if (wait > 0) await pause(wait);
    last = Date.now();
    const res = await fetchFn(`${EUTILS}${path}?${new URLSearchParams({ db: "pubmed", ...params })}`);
    if (!res.ok) throw new Error(`PubMed ${res.status}`);
    return res;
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

export async function auditClaim(text, { compounds, compoundName, client = pubmedClient(), read = 6 } = {}) {
  const parsed = parseClaim(text, compounds, compoundName);
  if (parsed.vague || !parsed.compound) {
    const d = decideVerdict(parsed, {}, []);
    return { claim: text, compound: parsed.compound?.name || null, rung: parsed.rung, population: parsed.population,
      ...d, counts: {}, studies: [], caveats: [], queries: {} };
  }
  const q = buildQueries(parsed);
  const counts = {}, ids = {};
  for (const [k, term] of Object.entries(q)) {
    const want = k === "humanRct" ? read : k === "human" ? read : 0;
    const r = await client.search(term, want);
    counts[k] = r.count; ids[k] = r.ids;
  }
  const toRead = [...new Set([...(ids.humanRct || []), ...(ids.human || [])])].slice(0, read * 2);
  const studies = (await client.fetch(toRead)).map(describeStudy);
  const d = decideVerdict(parsed, counts, studies);
  return { claim: text, compound: parsed.compound.name, rung: parsed.rung, population: parsed.population,
    ...d, counts, studies, caveats: caveats(parsed, counts, studies), queries: q };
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
