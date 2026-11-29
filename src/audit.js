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
      // Structured abstracts label their parts. Keep the labels: the conclusion is the
      // only part that states what the authors think the study showed.
      sections: [...art.matchAll(/<AbstractText([^>]*)>([\s\S]*?)<\/AbstractText>/g)].map(m => ({
        label: (m[1].match(/Label="([^"]*)"/) || ["", ""])[1],
        text: strip(m[2]),
      })),
      year: one(/<PubDate>[\s\S]*?<Year>(\d{4})<\/Year>/) || one(/<PubDate>[\s\S]*?<MedlineDate>(\d{4})/),
      journal: one(/<ISOAbbreviation>([\s\S]*?)<\/ISOAbbreviation>/),
      language: one(/<Language>(\w+)<\/Language>/),
      pubTypes: all(/<PublicationType[^>]*>([\s\S]*?)<\/PublicationType>/g),
      mesh: all(/<DescriptorName[^>]*>([\s\S]*?)<\/DescriptorName>/g),
    };
  });
}

// Which labelled part of a structured abstract states the finding.
const CONCLUSION_LABEL = /conclusion|interpretation|summary/i;

// Sentences about things that are not the claimed gain. A trial that reports
// "blood glucose did not differ" is reporting a control variable, not a null result,
// so reading direction off the whole tail of the abstract gets it backwards.
const CONTROL_TOPIC = /\b(blood glucose|plasma (insulin|glucose|concentration|level)|serum (level|concentration)|adverse events?|treatment-emergent|tolerability|safety profile|side effects?|baseline (characteristic|score|demographic)|demographics|body weight|heart rate|blood pressure|dropout|adherence|withdrew|discontinuation rate)\b/i;

const POSTHOC = /\b(post[- ]?hoc|secondary analys\w*|exploratory analys\w*|subgroup analys\w*|re-?analys\w*)\b/i;

// Words that mean the study gave the compound to someone, rather than measuring it.
const INTERVENTION = /\b(administ\w*|treated with|treatment with|received|supplement\w*|infusion|injected|injection|dosed?|dosing|randomi[sz]ed to|assigned to|intranasal\w*|subcutaneous\w*|intravenous\w*|orally|per os)\b/i;

// Did this study give the compound, or just measure it? Trials that measure a molecule
// as a biomarker mention it constantly and test nothing about taking it, so counting
// them as trials of the compound is how an auditor talks itself into "rct_supported".
export function testsCompound(rec, names) {
  if (!names || !names.length) return true;
  const text = `${rec.title} ${rec.abstract || ""}`.toLowerCase();
  for (const name of names) {
    let i = text.indexOf(name);
    while (i >= 0) {
      if (INTERVENTION.test(text.slice(Math.max(0, i - 140), i + name.length + 140))) return true;
      i = text.indexOf(name, i + 1);
    }
  }
  return false;
}

export function compoundNames(compound) {
  if (!compound) return [];
  return [compound.name, ...(compound.aliases || [])]
    .map(n => String(n).toLowerCase().trim()).filter(n => n.length > 2);
}

// The conclusion if the abstract is structured, otherwise the tail as before.
export function conclusionText(rec) {
  const labelled = (rec.sections || []).filter(s => CONCLUSION_LABEL.test(s.label || ""));
  if (labelled.length) return labelled.map(s => s.text).join(" ").trim();
  const ab = rec.abstract || "";
  return ab.slice(Math.floor(ab.length * 0.55));
}

// Direction, sentence by sentence. Sentences that are about the claimed outcome
// decide it; sentences about control variables are skipped.
export function readDirection(text, outcome) {
  const sentences = String(text).split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 12);
  let pos = 0, neg = 0, posOut = 0, negOut = 0;
  for (const raw of sentences) {
    const s = raw.toLowerCase();
    const onOutcome = outcome ? outcome.test(s) : false;
    if (CONTROL_TOPIC.test(s) && !onOutcome) continue;
    const n = NEGATIVE.test(s);
    const p = POSITIVE.test(s.replace(NEGATIVE, " "));
    if (n) { neg++; if (onOutcome) negOut++; }
    if (p) { pos++; if (onOutcome) posOut++; }
  }
  if (posOut || negOut) { pos = posOut; neg = negOut; }
  if (neg && !pos) return "no effect";
  if (pos && !neg) return "positive";
  if (pos && neg) return "mixed";
  return "unclear";
}

// How many people were in it. Used to weigh one trial against another.
// The number randomised is what counts, so prefer it when the abstract says it:
// trials also report how many they screened, which is much larger.
export function sampleSize(text) {
  const s = String(text);
  const ok = ns => ns.filter(n => n >= 4 && n < 200000);
  const nearby = i => s.slice(Math.max(0, i - 70), i + 95).toLowerCase();
  const screening = i => /screen|eligib|assessed for|invited|approached/.test(nearby(i));

  const assigned = [];
  for (const m of s.matchAll(/\b(\d{2,6})\s+(?:\w+\s+){0,3}?(?:were\s+|was\s+)?(?:randomly assigned|randomi[sz]ed|enrolled|allocated)\b/gi))
    assigned.push(Number(m[1]));
  for (const m of s.matchAll(/\b(?:randomly assigned|randomi[sz]ed|enrolled|allocated)\s+(\d{2,6})\b/gi))
    assigned.push(Number(m[1]));
  const firm = ok(assigned);
  if (firm.length) return Math.max(...firm);

  const found = [];
  for (const m of s.matchAll(/\bn\s*=\s*(\d{1,6})/gi)) if (!screening(m.index)) found.push(Number(m[1]));
  for (const m of s.matchAll(/\b(\d{2,6})\s+(?:\w+\s+){0,2}(?:participants|patients|subjects|volunteers|adults|men|women|males|females|individuals|children)\b/gi))
    if (!screening(m.index)) found.push(Number(m[1]));
  const pool = ok(found);
  return pool.length ? Math.max(...pool) : null;
}

export function describeStudy(rec, { outcome, names } = {}) {
  const text = `${rec.title} ${rec.abstract}`.toLowerCase();
  const meshHuman = rec.mesh.includes("Humans");
  const meshAnimal = rec.mesh.includes("Animals");
  // MeSH indexing lags, so new and non-MEDLINE records carry none. Without a text
  // fallback every freshly published human trial reads as an animal study and is dropped.
  const looksAnimal = /\b(rats?|mice|mouse|rodents?|rabbits?|macaques?|monkeys?|zebrafish|canine|porcine|in vitro|cell culture|cell line)\b/.test(text);
  const looksHuman = /\b(patients|participants|volunteers|subjects|men|women|children|adults)\b/.test(text);
  const human = meshHuman || (!meshAnimal && !looksAnimal && looksHuman);
  const rct = rec.pubTypes.includes("Randomized Controlled Trial");
  const meta = rec.pubTypes.includes("Meta-Analysis");
  const review = rec.pubTypes.some(p => /Review|Meta-Analysis/.test(p));
  const design = rct ? "randomised trial" : review ? "review" : human ? "human study"
    : (meshAnimal || looksAnimal) ? "animal study" : "other";
  // "Healthy controls" in a patient study does not make it a study of healthy people.
  const patientish = /\b(patients|disorder|disease|syndrome|impairment|dementia|stroke|schizophreni\w*|depress\w*|narcoleps\w*)\b/
    .test(String(rec.title).toLowerCase());
  const population = !human ? "animals"
    : rec.mesh.includes("Healthy Volunteers") || (/\bhealthy\b/.test(text) && !patientish) ? "healthy people" : "patients";
  const conclusion = conclusionText(rec);
  return { pmid: rec.pmid, year: rec.year, title: rec.title, journal: rec.journal, language: rec.language,
    design, population, direction: readDirection(conclusion, outcome), meta, postHoc: POSTHOC.test(text),
    testsCompound: testsCompound(rec, names), n: sampleSize(rec.abstract), conclusion: conclusion.slice(0, 300),
    rung: rungOf(text, "study"), hasAbstract: (rec.abstract || "").length > 0 };
}

// A trial's pull: bigger counts for more, a planned result counts for more than a
// subgroup found afterwards, a meta-analysis counts for several trials.
// log10 keeps it gentle: n=10 scores 1, n=100 scores 2, n=1000 scores 3.
export function studyWeight(s) {
  let w = Math.log10(Math.max(s.n || 20, 10));
  if (s.postHoc) w *= 0.5;
  if (s.meta) w *= 2;
  return w;
}

// Pure decision: counts and read studies in, verdict and reasons out.
export function decideVerdict(parsed, counts, studies) {
  if (parsed.vague) return { verdict: "not_a_factual_claim", reason: "The claim names no measurable outcome." };
  if (!parsed.compound) return { verdict: "no_evidence_found", reason: "No known compound named in the claim." };
  const gave = s => s.testsCompound !== false;
  const trials = studies.filter(s => s.design === "randomised trial" && s.population !== "animals" && gave(s)
    && (parsed.population !== "healthy" || s.population === "healthy people"));
  const weigh = ss => ss.reduce((t, s) => t + studyWeight(s), 0);
  const pos = trials.filter(s => s.direction === "positive");
  const neg = trials.filter(s => s.direction === "no effect");
  const mixed = trials.filter(s => s.direction === "mixed");
  // Mixed pulls both ways, so it can never break a tie on its own.
  const posW = weigh(pos) + 0.5 * weigh(mixed);
  const negW = weigh(neg) + 0.5 * weigh(mixed);
  const sizes = ss => ss.map(s => s.n).filter(Boolean).sort((a, b) => b - a).slice(0, 2).join(", ");
  if (counts.humanRct > 0 && trials.length > 0) {
    if (posW > negW) return { verdict: "rct_supported",
      reason: `${pos.length} of ${trials.length} trials read report a benefit, and they outweigh the null ones (${posW.toFixed(1)} vs ${negW.toFixed(1)} by size).` };
    if (negW > posW) return { verdict: "contradicted",
      reason: `${neg.length} of ${trials.length} trials read found no effect and outweigh the positive ones (${negW.toFixed(1)} vs ${posW.toFixed(1)} by size${sizes(neg) ? `; largest n=${sizes(neg)}` : ""}).` };
    return { verdict: "rct_supported",
      reason: `${trials.length} matching trials read, but their conclusions state no clear direction. Read them before trusting this.` };
  }
  // Human records can all turn out to be studies that measured the compound rather than
  // gave it. Reporting human evidence then would credit the claim with studies that
  // never tested it, so fall through to whatever did test it.
  const humanRead = studies.filter(s => s.population !== "animals");
  if (humanRead.length > 0 && !humanRead.some(gave)) {
    if (counts.animal > 0) return { verdict: "animal_only",
      reason: `${counts.animal} animal records. Of ${humanRead.length} human records read, none gave the compound to anyone; they measure it.` };
    return { verdict: "no_evidence_found",
      reason: `Of ${humanRead.length} human records read, none gave the compound to anyone; they measure it. No study tests this claim.` };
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

// PubMed allows 3 requests a second without a key and 10 with one, and answers 429
// when you go over. A whole gold file is hundreds of requests, so one refusal must not
// end the run: back off and try again. Set NCBI_API_KEY to go faster.
export function pubmedClient(fetchFn = fetch, gapMs, { apiKey = process?.env?.NCBI_API_KEY, retries = 4 } = {}) {
  const gap = gapMs ?? (apiKey ? 120 : 400);
  let last = 0;
  async function get(path, params) {
    let backoff = 800;
    for (let attempt = 0; ; attempt++) {
      const wait = last + gap - Date.now();
      if (wait > 0) await pause(wait);
      last = Date.now();
      const query = new URLSearchParams({ db: "pubmed", ...params, ...(apiKey ? { api_key: apiKey } : {}) });
      let res;
      try {
        res = await fetchFn(`${EUTILS}${path}?${query}`);
      } catch (err) {
        if (attempt >= retries) throw err;
        await pause(backoff); backoff *= 2; continue;
      }
      if (res.ok) return res;
      // 429 is rate limiting and 5xx is NCBI having a moment; both are worth retrying.
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        await pause(backoff); backoff *= 2; continue;
      }
      throw new Error(`PubMed ${res.status}`);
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
  // Judge each abstract against the gain the claim is about, not against any sentence in it.
  const outcome = parsed.rung ? RUNGS.find(r => r.id === parsed.rung).study : null;
  const names = compoundNames(parsed.compound);
  const studies = (await client.fetch(toRead)).map(rec => describeStudy(rec, { outcome, names }));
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
