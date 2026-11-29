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

// A claim this auditor refuses to score keeps its own wording, because "too
// vague" is not why it was refused.
const NOT_SCOREABLE = "Not scoreable as written";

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
  { id: "learn", label: "Learn", text: "take in new material faster, and recall it later",
    claim: /\b(learn\w*|memory|remember\w*|recall|study\w*)\b/,
    study: /\b(learning|recall|declarative memory|verbal memory|episodic memory|maze|novel object|word lists?)\b|(?<!working )\bmemory\b/ },
  { id: "keep", label: "Keep", text: "still have it weeks later, off the drug",
    claim: /\b(retain\w*|retention|lasting|long[- ]term|permanent\w*)\b/,
    study: /\b(memory retention|retention (test|interval)|retained (after|at)|washout|treatment-free|after (the )?(end|cessation|discontinuation|withdrawal) of (treatment|administration|dosing|the drug)|after (treatment|dosing) (ended|stopped|was stopped))\b/ },
  { id: "transfer", label: "Transfer", text: "solve problems you have never seen",
    claim: /\b(transfer|problem[- ]solving|creativ\w*|reasoning|intelligen\w*|genius)\b/,
    study: /\b(transfer (of|to)|transferred to|generali[sz]ation|generali[sz]ed to|novel problems?|fluid intelligence)\b/ },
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
// A denial ("does not improve memory") is a claim about the same evidence read
// the other way round. The verdicts below cannot express it, so it is refused.
const DENIAL = /\b(does not|does ?n't|do not|do ?n't|cannot|can ?not|can ?'t|is not|is ?n't|are not|are ?n't|was not|were not|no better than|has no effect|have no effect|fails? to|failed to|never|without any)\b/;
const HEALTHY_CLAIM = /\b(healthy|normal|everyone|anyone)\b/;
const STOP = new Set(("a an and are as at be been by can could for from has have in into is it its of on or " +
  "than that the their this to was were will with without who people humans human adults adult patients " +
  "healthy produces produce clinically meaningful significant significantly causes caused naturally occurring " +
  "found used using users use improves improve speeds speed").split(" "));

const NEGATIVE = /\b(no (statistically )?significant|no (clinically )?meaningful|no (effect|difference|benefit|improvement)|did not (significantly )?(improve|differ|slow|reduce|change|affect|show)|not efficacious|was not (effective|efficacious)|were not (effective|different)|failed to|no evidence of)\b/g;
// Sentences where a null is good news or beside the point: harms, blood levels,
// and the line that says the groups matched before treatment started.
const SIDE_NOTE = /\b(adverse|side effects?|safety|tolerab\w*|blood glucose|plasma (insulin|glucose)|fatalit\w*)\b|\b(did not differ|were similar|were comparable|no differences?)\b[^.;]{0,40}baseline|baseline[^.;]{0,40}\b(did not differ|were similar|were comparable|no differences?)\b/;
// Better, worse, and smaller. Smaller is only good news when the claim is about
// something you want less of: fatigue, or a disease getting worse.
const BETTER = /\b(significantly (improved|enhanced|increased|better|higher|greater|faster|more)|improved|improves|improvements? in|enhanced|enhances|beneficial effect|was effective|were effective|reversed|rescued|restored|facilitated|outperformed|superior|greater with|greater (improvement|reduction)s?)\b/;
const WORSE = /\b(significantly (decreased|reduced|lower|worse|slower|fewer)|impair\w*|worsen\w*|deteriorat\w*|detriment\w*|declined (significantly|further))\b/;
const SMALLER = /\b(significantly (decreased|reduced|lower|lowered|shorter|fewer|less)|reductions? in|decreases? in|reduced|lowered|lowering|slowed|attenuated)\b/;

// Every compound the claim names. A shorter name swallowed by a longer one
// ("insulin" inside "intranasal insulin") is one compound, not two.
export function findCompounds(text, compounds) {
  const t = text.toLowerCase();
  const hits = [];
  for (const c of compounds) {
    let best = "";
    for (const name of [c.name, ...(c.aliases || [])]) {
      const n = name.toLowerCase().trim();
      if (n.length > 2 && t.includes(n) && n.length > best.length) best = n;
    }
    if (best) hits.push({ compound: c, hit: best });
  }
  return hits
    .filter(h => !hits.some(o => o !== h && o.hit.length > h.hit.length && o.hit.includes(h.hit)))
    .sort((a, b) => b.hit.length - a.hit.length)
    .map(h => h.compound);
}

export function findCompound(text, compounds) {
  return findCompounds(text, compounds)[0] || null;
}

// Highest rung a piece of text mentions, using either the claim or the study patterns.
export function rungOf(text, kind = "claim") {
  const t = text.toLowerCase();
  let found = null;
  for (const r of RUNGS) if (r[kind].test(t)) found = r.id;
  return found;
}

export function parseClaim(text, compounds, compoundName) {
  const named = compoundName ? [] : findCompounds(text, compounds);
  const compound = compoundName
    ? compounds.find(c => c.name.toLowerCase() === compoundName.toLowerCase()) || { name: compoundName, aliases: [], query: compoundName }
    : named[0] || null;
  const lower = text.toLowerCase();
  const denied = DENIAL.test(lower);
  const extraCompounds = named.slice(1).map(c => c.name);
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
  return { text, compound, rung, population, vague, denied, extraCompounds, terms,
    conditionQuery: condition ? condition[2] : "" };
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
      // A structured abstract labels its own parts. Keeping the labels means the
      // conclusion can be read directly instead of guessed at by position.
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
  const measured = new RegExp(`(serum|plasma|circulating|csf|cerebrospinal|blood|levels? of|concentrations? of|associated with|predicts?|via|through|induc\\w*|upregulat\\w*|restor\\w*|elevat\\w*|increas\\w*|decreas\\w*|reduc\\w*|lower\\w*|rais\\w*)\\W+(\\S+\\W+){0,2}${n}`
    + `|${n}\\W+(\\S+\\W+){0,2}(levels?|concentrations?|polymorphisms?|genes?|genotypes?|expression|deficiency|signaling)`
    + `|\\b(gene|genotypes?|alleles?|polymorphisms?|variants?|haplotypes?|status)\\W+(\\S+\\W+){0,2}${n}`
    + `|${n}\\W+(\\S+\\W+){0,3}(associated with|correlat\\w*|predict\\w*|allele|genotype)`);
  const blocked = new RegExp(`${n}[\\w\\s-]{0,25}(antagonists?|blockers?|agonists?)`);
  return !measured.test(t) && !blocked.test(t);
}

// Words that name a patient group. A trial "in multiple sclerosis" is not a
// trial in healthy people, however often the abstract says "healthy controls".
const PATIENT_TEXT = /\b(patients?|multiple sclerosis|alzheimer\w*|parkinson\w*|schizophren\w*|depressi\w*|diabet\w*|obes\w*|stroke|epileps\w*|dementia|impairment|injury|cancer|\bhiv\b|autis\w*|adhd|insomnia|narcoleps\w*|apn(o|)ea|encephalopath\w*|syndrome|disease|disorder|deficiency)\b/;

// The sentences that speak to the claimed outcome. A study can report a null on
// the claimed outcome and a win on something else in the same abstract.
// Which labelled part of a structured abstract is the authors' own verdict.
const CONCLUSION_LABEL = /conclusion|interpretation/i;

// The conclusion, when the journal labelled one. Better than keeping the back half
// of the abstract: a long FINDINGS section pushes the conclusion out of that window,
// and "the back 45%" of an unlabelled abstract is a guess about where results start.
export function conclusionText(rec) {
  return ((rec && rec.sections) || []).filter(s => CONCLUSION_LABEL.test(s.label || ""))
    .map(s => s.text).join(" ").trim();
}

export function resultSentences(abstract, outcomeTerms = [], { whole = false } = {}) {
  // Split first, then keep the back half: cutting the abstract by character
  // count can cut a sentence in half and lose the "did not" in front of it.
  // A labelled conclusion is already the part we want, so it is kept whole.
  const sentences = abstract.toLowerCase().split(/(?<=[.;])\s+/).filter(Boolean);
  const all = (whole ? sentences : sentences.slice(Math.floor(sentences.length * 0.45)))
    .filter(sentence => !SIDE_NOTE.test(sentence));
  const onOutcome = outcomeTerms.length
    ? all.filter(sentence => outcomeTerms.some(term => term.includes(" ")
        ? sentence.includes(term.toLowerCase()) : sentence.includes(stem(term))))
    : [];
  return { text: (onOutcome.length ? onOutcome : all).join(" "), onClaimedOutcome: onOutcome.length > 0 };
}

export function readDirection(text, { lessIsBetter = false } = {}) {
  const neg = NEGATIVE.test(text);
  const said = text.replace(NEGATIVE, " ");
  const better = BETTER.test(said) || (lessIsBetter && SMALLER.test(said));
  const worse = !lessIsBetter && WORSE.test(said);
  if (better && (neg || worse)) return "mixed";
  if (better) return "positive";
  if (worse) return "worse";
  if (neg) return "no effect";
  return "unclear";
}

export function describeStudy(rec, compound = null, parsed = null) {
  const text = `${rec.title} ${rec.abstract}`.toLowerCase();
  // A study tagged both Humans and Animals, or one done in cultured cells, is not
  // evidence in people. Human tissue in a dish is still a dish.
  const inVitro = rec.mesh.includes("Cells, Cultured") || rec.mesh.includes("In Vitro Techniques")
    || /\b(in vitro|cell culture|cultured (cells|fibroblasts)|explants?)\b/.test(text);
  // MeSH indexing lags by months, so a just-published human trial can carry no MeSH
  // at all. Requiring the Humans tag outright made those read as animal studies, which
  // relevantStudies then drops, so the newest trials were invisible. Fall back to the text.
  const unindexed = rec.mesh.length === 0;
  const saysPeople = /\b(patients?|participants?|volunteers?|subjects?|men|women|children|adults?)\b/.test(text);
  const human = (rec.mesh.includes("Humans") || (unindexed && saysPeople))
    && !rec.mesh.includes("Animals") && !inVitro && !ANIMAL_TITLE.test(rec.title.toLowerCase());
  const rct = rec.pubTypes.includes("Randomized Controlled Trial");
  const review = rec.pubTypes.some(p => /Review|Meta-Analysis/.test(p));
  const design = rct ? "randomised trial" : review ? "review" : human ? "human study" : rec.mesh.includes("Animals") ? "animal study" : "other";
  const title = rec.title.toLowerCase();
  const population = !human ? "animals"
    : PATIENT_TEXT.test(title) ? "patients"
    : rec.mesh.includes("Healthy Volunteers") || /\bhealthy\b/.test(title)
      || /\bhealthy (volunteers|participants|subjects|adults|men|women|young|individuals|people|humans)\b/.test(text)
      ? "healthy people" : "patients";
  // Read the results and conclusions, and only the sentences about the claimed
  // outcome when the abstract has any. Skip safety and blood-level sentences,
  // where "did not differ" is good news.
  const outcomeTerms = parsed ? (parsed.widenedFrom ?? parsed.terms ?? []) : [];
  const conclusion = conclusionText(rec);
  const result = conclusion
    ? resultSentences(conclusion, outcomeTerms, { whole: true })
    : resultSentences(rec.abstract, outcomeTerms);
  const lessIsBetter = !!parsed && (parsed.rung === "alert" || isCondition(parsed.population));
  const direction = readDirection(result.text, { lessIsBetter });
  return { pmid: rec.pmid, year: rec.year, title: rec.title, journal: rec.journal, language: rec.language,
    design, population, direction, readOnClaimedOutcome: result.onClaimedOutcome,
    rung: rungOf(text, "study"), hasAbstract: rec.abstract.length > 0,
    n: sampleSize(rec.abstract), postHoc: POSTHOC.test(text), meta: rec.pubTypes.includes("Meta-Analysis"),
    readFromConclusion: conclusion.length > 0,
    treatment: isTreatment(rec.title, compound), inVitro, text };
}

const POSTHOC = /\b(post[- ]?hoc|secondary analys\w*|exploratory analys\w*|subgroup analys\w*|re-?analys\w*)\b/i;

// How many people were in it. Trials report how many they screened as well as how
// many they randomised, and the screened number is much larger, so prefer the
// randomised one when the abstract says it.
export function sampleSize(text) {
  const s = String(text || "");
  const keep = ns => ns.filter(n => n >= 4 && n < 200000);
  const screening = i => /screen|eligib|assessed for|invited|approached/
    .test(s.slice(Math.max(0, i - 70), i + 95).toLowerCase());

  const assigned = [];
  for (const m of s.matchAll(/\b(\d{2,6})\s+(?:\w+\s+){0,3}?(?:were\s+|was\s+)?(?:randomly assigned|randomi[sz]ed|enrolled|allocated)\b/gi))
    assigned.push(Number(m[1]));
  for (const m of s.matchAll(/\b(?:randomly assigned|randomi[sz]ed|enrolled|allocated)\s+(\d{2,6})\b/gi))
    assigned.push(Number(m[1]));
  const firm = keep(assigned);
  if (firm.length) return Math.max(...firm);

  const found = [];
  for (const m of s.matchAll(/\bn\s*=\s*(\d{1,6})/gi)) if (!screening(m.index)) found.push(Number(m[1]));
  for (const m of s.matchAll(/\b(\d{2,6})\s+(?:\w+\s+){0,2}(?:participants|patients|subjects|volunteers|adults|men|women|males|females|individuals|children)\b/gi))
    if (!screening(m.index)) found.push(Number(m[1]));
  const pool = keep(found);
  return pool.length ? Math.max(...pool) : null;
}

// What one trial is worth against another. Counting trials alone lets a twenty-person
// subgroup finding cancel a three-hundred-person null. log10 keeps it gentle: n=10
// scores 1, n=100 scores 2, n=1000 scores 3.
export function studyWeight(s) {
  let w = Math.log10(Math.max(s.n || 20, 10));
  if (s.postHoc) w *= 0.5;
  if (s.meta) w *= 2;
  return w;
}

const rungIndex = id => RUNGS.findIndex(r => r.id === id);

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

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
  if (parsed.denied) return { verdict: "not_a_factual_claim", verdictText: NOT_SCOREABLE,
    reason: "The claim is phrased as a denial. These verdicts say what the evidence supports, not what it rules out, so rewrite it as the positive claim." };
  if (parsed.extraCompounds?.length) return { verdict: "not_a_factual_claim", verdictText: NOT_SCOREABLE,
    reason: `The claim names more than one compound (${parsed.compound.name} and ${parsed.extraCompounds.join(", ")}). Audit one at a time.` };
  if (parsed.vague) return { verdict: "not_a_factual_claim", reason: "The claim names no measurable outcome." };
  if (!parsed.compound) return { verdict: "no_evidence_found", reason: "No known compound named in the claim." };
  const relevant = relevantStudies(parsed, studies);
  const trials = relevant.filter(s => s.design === "randomised trial");
  // Only a clear win counts as support. A trial that reports a benefit on one
  // outcome and a null on the claimed one is a disagreement with itself.
  const posStudies = trials.filter(s => s.direction === "positive");
  const negStudies = trials.filter(s => s.direction === "no effect" || s.direction === "worse");
  const pos = posStudies.length;
  const neg = negStudies.length;
  const mixed = trials.filter(s => s.direction === "mixed").length;
  const also = mixed ? ` ${mixed} report a benefit on another outcome and no effect on this one.` : "";
  // Weighed by size, so the bigger trial wins a disagreement rather than the commoner one.
  const weigh = ss => ss.reduce((t, s) => t + studyWeight(s), 0);
  const posW = weigh(posStudies), negW = weigh(negStudies);
  const by = ` Weighed by size: ${posW.toFixed(1)} for, ${negW.toFixed(1)} against.`;
  const biggest = ss => { const n = ss.map(s => s.n).filter(Boolean); return n.length ? ` Largest n=${Math.max(...n)}.` : ""; };
  if (pos && posW > negW) return { verdict: "rct_supported", reason: `${pos} of ${plural(trials.length, "matching trial", "matching trials")} ${pos === 1 ? "reports" : "report"} a benefit on the claimed outcome, ${neg} found none.${by}${biggest(posStudies)}${also}` };
  if (neg > 0 && negW === posW) return { verdict: "contradicted", mixed: true, reason: `Trials disagree and neither side is bigger: ${neg} found no effect and ${pos} report a benefit, so the claim is not established.${also}` };
  if (neg > 0) return { verdict: "contradicted", reason: `${neg} of ${plural(trials.length, "matching trial", "matching trials")} found no effect on the claimed outcome and outweigh the ${pos} reporting a benefit.${by}${biggest(negStudies)}${also}` };
  if (mixed > 0 && relevant.length) return { verdict: "human_uncontrolled",
    reason: `${mixed} of ${plural(trials.length, "matching trial", "matching trials")} ${mixed === 1 ? "reports" : "report"} a benefit on another outcome but not on the claimed one, so nothing supports the claim as written.` };
  if (relevant.length) return { verdict: "human_uncontrolled", reason: `${plural(relevant.length, "human study matches", "human studies match")}, none a randomised trial with a clear result.` };
  if (counts.animal > 0) return { verdict: "animal_only", reason: `${plural(counts.animal, "animal record", "animal records")}. No human study read tested this compound on this outcome.` };
  return { verdict: "no_evidence_found", reason: "Nothing matched the compound and the outcome." };
}

export function caveats(parsed, counts, studies) {
  const out = [];
  if (parsed.population === "healthy" && counts.humanAnyPopulation > counts.human)
    out.push(`${counts.humanAnyPopulation - counts.human} human records are in patients. The claim is about healthy people.`);
  if (counts.all > 0 && counts.russian / counts.all >= 0.2)
    out.push(`${counts.russian} of ${counts.all} matching records are in Russian, so English abstracts may be missing.`);
  const relevant = relevantStudies(parsed, studies);
  const trials = relevant.filter(s => s.design === "randomised trial");
  const unclear = trials.filter(s => s.direction === "unclear").length;
  if (unclear) out.push(unclear === 1 ? "One matching trial states no clear result in its abstract. Read it before trusting this verdict."
    : `${unclear} matching trials state no clear result in their abstracts. Read them before trusting this verdict.`);
  const decisive = trials.filter(s => s.direction !== "unclear");
  if (decisive.length === 1) out.push(`One trial carries this verdict: PMID ${decisive[0].pmid}, "${decisive[0].title}". Read it before repeating the claim either way.`);
  const offOutcome = decisive.filter(s => !s.readOnClaimedOutcome).length;
  if (offOutcome) out.push(offOutcome === 1 ? "One trial read never names the claimed outcome in its results, so its direction comes from the abstract as a whole."
    : `${offOutcome} of the trials read never name the claimed outcome in their results, so their direction comes from the abstract as a whole.`);
  const offTarget = studies.filter(s => s.population !== "animals" && s.design !== "review" && !s.treatment).length;
  if (offTarget) out.push(`${plural(offTarget, "human record", "human records")} only measured or blocked ${parsed.compound.name}, so ${offTarget === 1 ? "it does" : "they do"} not count.`);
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
  if (parsed.vague || parsed.denied || parsed.extraCompounds?.length || !parsed.compound) {
    const d = decideVerdict(parsed, {}, []);
    return { claim: text, compound: parsed.compound?.name || null, rung: parsed.rung, population: parsed.population,
      ...d, verdictText: d.verdictText ?? VERDICT_TEXT[d.verdict], tier: "none", counts: {}, studies: [], caveats: [], queries: {} };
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
  const studies = (await client.fetch(toRead)).map(r => describeStudy(r, parsed.compound, parsed));
  const counted = new Set(relevantStudies(parsed, studies).map(s => s.pmid));
  for (const s of studies) s.counted = counted.has(s.pmid);
  const d = decideVerdict(parsed, counts, studies);
  const notes = caveats(parsed, counts, studies);
  if (widened) notes.unshift(`No human record mentioned ${parsed.widenedFrom.join(", ")}, so the search widened to every human study of ${parsed.compound.name}.`);
  return { claim: text, compound: parsed.compound.name, rung: parsed.rung, population: parsed.population,
    ...d, verdictText: d.verdictText ?? VERDICT_TEXT[d.verdict], tier: evidenceTier(parsed, counts, studies),
    counts, studies, caveats: notes, queries: q, widened };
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
