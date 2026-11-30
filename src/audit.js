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
  human_uncontrolled: "Studies in people, no clear trial of the claim",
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
const DENIAL = /\b(does not|does ?n't|do not|do ?n't|cannot|can ?not|can ?'t|is not|is ?n't|are not|are ?n't|was not|were not|no better than|ha(s|ve) no|shows? no|does nothing|fails? to|failed to|never|without any)\b/;
// Curly apostrophes ("doesn’t") read as straight ones.
const plain = text => text.toLowerCase().replace(/[\u2018\u2019\u02bc]/g, "'");
const HEALTHY_CLAIM = /\b(healthy|normal|everyone|anyone)\b/;
const STOP = new Set(("a an and are as at be been by can could for from has have in into is it its of on or " +
  "than that the their this to was were will with without who people humans human adults adult patients " +
  "healthy produces produce clinically meaningful significant significantly causes caused naturally occurring " +
  "found used using users use improves improve speeds speed").split(" "));

const NEGATIVE = /\b(no (statistically )?significant|no (clinically )?meaningful|no (effect|difference|benefit|improvement|change|gain|enhancement)|did not (significantly )?(improve|enhance|increase|benefit|differ|slow|reduce|change|affect|alter|show)|((was|were|is|are) )?not (significantly |statistically )?(improved|enhanced|increased|better|changed|affected|altered|different|superior|effective|efficacious)|failed to|no evidence of)\b/g;
// Sentences where a null is good news or beside the point: harms, blood levels,
// and the line that says the groups matched before treatment started.
const SIDE_NOTE = /\b(adverse|side effects?|safety|tolerab\w*|blood glucose|plasma (insulin|glucose)|fatalit\w*)\b|\b(did not differ|were similar|were comparable|no differences?)\b[^.;]{0,40}baseline|baseline[^.;]{0,40}\b(did not differ|were similar|were comparable|no differences?)\b/;
// Better, worse, and smaller. Smaller is only good news when the claim is about
// something you want less of: fatigue, or a disease getting worse.
const BETTER = /\b(significantly (improved|enhanced|increased|better|higher|greater|faster|more)|improved|improves|improvements? in|enhanced|enhances|beneficial effect|was effective|were effective|reversed|rescued|restored|facilitated|outperformed|superior|greater with|greater (improvement|reduction)s?)\b/;
const WORSE = /\b(significantly (decreased|reduced|lower|worse|slower|fewer)|impair\w*|worsen\w*|deteriorat\w*|detriment\w*|declined (significantly|further))\b/;
const SMALLER = /\b(significantly (decreased|reduced|lower|lowered|shorter|fewer|less)|reductions? in|decreases? in|reduced|lowered|lowering|slowed|attenuated)\b/;
// Smaller is good news only for the thing the claim wants less of. "Reduced
// decline" supports a claim; "reduced cognition" does not.
const BAD = /\b(declin\w*|progression|deteriorat\w*|symptoms?|severity|fatigue|sleepiness|drowsiness|lapses?|errors?|weight|body mass|bmi|waist|fat|adipos\w*|visceral|hba1c|glycated|glucose|risk|mortality|pain|anxiety|depress\w*|impairment|deficits?|relapses?|atrophy|lesions?)\b/;
const SMALLER_BAD = new RegExp(`(${SMALLER.source})[^.;]{0,60}${BAD.source}|${BAD.source}[^.;]{0,60}(${SMALLER.source})`);
// What a claim wants less of: "slows decline", "lowers HbA1c", "weight loss".
const WANT_LESS = /\b(reduc\w*|lower\w*|slows?|slowing|prevents?|protects?|less|fewer|decreas\w*|against|loss|lose|delays?|counteracts?)\b/;
// A memory that keeps coming back after a trauma is a symptom, not learning.
const SYMPTOM_MEMORY = /\b(intrusive|intrusion|traumatic|trauma(-\w+)?|aversive|fear|drug|craving|false) memor(y|ies)\b|\bfear extinction\b/g;

// People write these names every way there is: BPC-157, BPC 157, BPC157, and with a
// non-breaking hyphen when it was pasted off a web page. Matching the literal string
// found only the spelling we happened to list, so a claim about "BPC 157" was read as
// naming no compound at all and nothing was searched. Build one pattern per name that
// treats any run of separators, or none, as the same thing.
const SEP_CLASS = "[\\s\\-\\u2010-\\u2015\\u2212_/.]*";
const SEP_SPLIT = /[\s\-‐-―−_/.]+/;

function namePattern(name) {
  const parts = name.toLowerCase().trim().split(SEP_SPLIT).filter(Boolean)
    // A letter-to-digit join counts as a separator too, so "bpc157" matches "bpc 157".
    // Split before escaping, or the escape sequences inside SEP_CLASS get mangled.
    .flatMap(p => p.split(/(?<=[a-z])(?=\d)|(?<=\d)(?=[a-z])/))
    .filter(Boolean)
    .map(p => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!parts.length) return null;
  return new RegExp(`(?<![a-z0-9])${parts.join(SEP_CLASS)}(?![a-z0-9])`);
}

// Built once per name rather than once per claim.
const patternCache = new Map();
export function matchesName(text, name) {
  const n = String(name || "").toLowerCase().trim();
  if (n.length < 3) return false;
  if (!patternCache.has(n)) patternCache.set(n, namePattern(n));
  const re = patternCache.get(n);
  return re ? re.test(text) : false;
}

// Every compound the claim names. A shorter name swallowed by a longer one
// ("insulin" inside "intranasal insulin") is one compound, not two.
export function findCompounds(text, compounds) {
  const t = text.toLowerCase();
  const hits = [];
  for (const c of compounds) {
    let best = "";
    for (const name of [c.name, ...(c.aliases || [])]) {
      const n = name.toLowerCase().trim();
      if (n.length > 2 && matchesName(t, n) && n.length > best.length) best = n;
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
  const lower = plain(text);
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
      year: one(/<PubDate>[\s\S]*?<Year>(\d{4})<\/Year>/) || one(/<PubDate>[\s\S]*?<MedlineDate>(\d{4})/),
      journal: one(/<ISOAbbreviation>([\s\S]*?)<\/ISOAbbreviation>/),
      language: one(/<Language>(\w+)<\/Language>/),
      pubTypes: all(/<PublicationType[^>]*>([\s\S]*?)<\/PublicationType>/g),
      mesh: all(/<DescriptorName[^>]*>([\s\S]*?)<\/DescriptorName>/g),
    };
  });
}

const escapeRe = t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// A brain scan with no task measures Signal, whatever brain regions it names.
const IMAGING_TITLE = /\b(imaging|fmri|functional magnetic resonance|connectom\w*|cerebral blood flow|electroencephalogra\w*|eeg)\b/;
const BEHAVIOUR = /\b(tasks?|tests?|recall\w*|retention|performance|scores?|accuracy|reaction times?)\b/;
// Learned fear is a model for anxiety. A study of it does not speak to a claim
// about everyday memory or learning.
const FEAR_TITLE = /\bfear (acquisition|conditioning|generali[sz]ation|learning|extinction|memor\w*)\b|\baversive (conditioning|learning|social stimuli|stimuli|memor\w*)\b|\bthreat (learning|conditioning|memor\w*)\b|\btrauma(-\w+)? memor\w*/i;
// Papers that describe how a trial will run carry no results.
export const DESIGN_PAPER = /\b(design of|rationale and design|study design|study protocol|trial protocol|protocol for|baseline characteristics)\b/i;

// A title can skip the compound's name ("Central nervous insulin signaling in
// sleep") while the abstract says it was given against placebo.
export function givenAgainstPlacebo(abstract, compound) {
  if (!compound) return false;
  const a = abstract.toLowerCase();
  return [compound.name, ...(compound.aliases || [])].map(n => n.toLowerCase()).filter(n => n.length > 2).some(n => {
    const e = escapeRe(n);
    return new RegExp(`${e}\\s*(\\([^)]{0,20}\\)\\s*)?(or|versus|vs\\.?)\\s+placebo|placebo\\s+(or|versus|vs\\.?)\\s+${e}`).test(a);
  });
}

const ANIMAL_TITLE = /\b(mice|mouse|murine|rats?|rodents?|monkeys?|non-?human primates?|macaques?|zebrafish|in vitro|cell lines?)\b/;

const namesCompound = (title, compound) => !!compound && [compound.name, ...(compound.aliases || [])]
  .some(n => matchesName(title.toLowerCase(), n));

// Was the compound the treatment, or only something measured or blocked?
export function isTreatment(title, compound) {
  if (!compound) return false;
  const t = title.toLowerCase();
  // Titles spell the name their own way too, so find it the same flexible way and
  // then look around whichever spelling the title actually used.
  const hit = [compound.name, ...(compound.aliases || [])].map(n => n.toLowerCase().trim())
    .filter(n => n.length > 2).sort((a, b) => b.length - a.length).find(n => matchesName(t, n));
  if (!hit) return false;
  const spelled = (t.match(namePattern(hit)) || [hit])[0];
  const n = escapeRe(spelled);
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
export function resultSentences(abstract, outcomeTerms = []) {
  // Split first, then keep the back half: cutting the abstract by character
  // count can cut a sentence in half and lose the "did not" in front of it.
  const sentences = abstract.toLowerCase().split(/(?<=[.;])\s+/).filter(Boolean);
  const all = sentences.slice(Math.floor(sentences.length * 0.45))
    .filter(sentence => !SIDE_NOTE.test(sentence));
  const onOutcome = outcomeTerms.length
    ? all.filter(sentence => outcomeTerms.some(term => hasTerm(sentence, term)))
    : [];
  return { text: (onOutcome.length ? onOutcome : all).join(" "), onClaimedOutcome: onOutcome.length > 0 };
}

export function readDirection(text, { lessIsBetter = false } = {}) {
  const neg = NEGATIVE.test(text);
  const said = text.replace(NEGATIVE, " ");
  const better = BETTER.test(said) || (lessIsBetter && SMALLER_BAD.test(said));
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
  const inVitro = rec.mesh.some(m => /^(Cells, Cultured|In Vitro Techniques|Cell Line\b.*)$/.test(m))
    || /\b(in vitro|cell culture|cultured (cells|fibroblasts)|explants?)\b/.test(text);
  const human = rec.mesh.includes("Humans") && !rec.mesh.includes("Animals")
    && !inVitro && !ANIMAL_TITLE.test(rec.title.toLowerCase());
  const rct = rec.pubTypes.includes("Randomized Controlled Trial");
  const review = rec.pubTypes.some(p => /Review|Meta-Analysis/.test(p));
  const design = rct ? "randomised trial" : review ? "review" : human ? "human study" : rec.mesh.includes("Animals") ? "animal study" : "other";
  const title = rec.title.toLowerCase();
  const population = !human ? "animals"
    : PATIENT_TEXT.test(title) ? "patients"
    : rec.mesh.includes("Healthy Volunteers") || /\bhealthy\b/.test(title)
      || /\bhealthy,?\s+((normal[- ]weight|young|older|elderly|male|female|adult|lean|non-?obese)\s+)?(volunteers|participants|subjects|adults|men|women|young|individuals|people|humans|males|females)\b/.test(text)
      ? "healthy people" : "patients";
  // Read the results and conclusions, and only the sentences about the claimed
  // outcome when the abstract has any. Skip safety and blood-level sentences,
  // where "did not differ" is good news.
  const outcomeTerms = parsed ? (parsed.widenedFrom ?? parsed.terms ?? []) : [];
  const result = resultSentences(rec.abstract, outcomeTerms);
  const lessIsBetter = !!parsed && (parsed.rung === "alert" || WANT_LESS.test(plain(parsed.text)));
  const direction = readDirection(result.text, { lessIsBetter });
  return { pmid: rec.pmid, year: rec.year, title: rec.title, journal: rec.journal, language: rec.language,
    design, population, direction, readOnClaimedOutcome: result.onClaimedOutcome,
    rung: IMAGING_TITLE.test(title) && !BEHAVIOUR.test(outcomeText(rec)) ? "signal" : rungOf(text, "study"),
    hasAbstract: rec.abstract.length > 0,
    treatment: isTreatment(rec.title, compound) || (!namesCompound(rec.title, compound) && givenAgainstPlacebo(rec.abstract, compound)),
    inVitro, text, outcomeText: outcomeText(rec) };
}

const rungIndex = id => RUNGS.findIndex(r => r.id === id);

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

const isCondition = population => population !== "healthy" && population !== "any";

// Does this study measure what the claim is about? Checked when reading, so a
// widened search cannot slip in a study of the same compound on another outcome.
const stem = word => { const w = word.toLowerCase().replace(/(ies|ing|ed|es|s)$/, ""); return w.length >= 4 ? w : word.toLowerCase(); };
// A stemmed word has to end where an inflection ends: "heals" finds "healed" and
// "healing" but not "healthy", which would make every study of healthy adults a
// study of healing. The front stays open, so "cognitive" still finds "neurocognitive".
const INFLECTION = "(?:e|d|s|es|ed|red|ing|ring|ies|y|er|ers|ion|ions|tion|tions|ment|ments|ly)?";
const hasTerm = (text, term) => term.includes(" ") ? text.includes(term.toLowerCase())
  : new RegExp(`${escapeRe(stem(term))}${INFLECTION}(?![a-z])`).test(text);

// Where a study says what it measured: the title and the abstract after its
// opening background sentences. "Insulin is known for memory; we tested taste"
// is a taste study.
export function outcomeText(rec) {
  const sentences = rec.abstract.toLowerCase().split(/(?<=[.;])\s+/).filter(Boolean);
  const skip = sentences.length > 2 ? Math.max(1, Math.floor(sentences.length * 0.2)) : 0;
  return `${rec.title.toLowerCase()} ${sentences.slice(skip).join(" ")}`.replace(SYMPTOM_MEMORY, " ");
}

export function mentionsOutcome(parsed, study) {
  const want = parsed.widenedFrom || parsed.terms;
  if (!want || !want.length) return true;
  const text = study.outcomeText ?? study.text;
  return want.some(term => hasTerm(text, term));
}

// The studies that can speak to this claim: people, given this compound, in the
// claimed population, measuring the claimed kind of gain or higher. A claim about
// a disease is about slowing or repairing it, so any cognitive measure counts there.
export function relevantStudies(parsed, studies) {
  return studies.filter(s => !whyNotCounted(parsed, s));
}

// Why a study read for this claim does not count, in words for the evidence
// card, or null when it counts.
export function whyNotCounted(parsed, s) {
  if (s.population === "animals") return s.inVitro ? "cells in a dish" : "a study in animals";
  if (s.design === "review") return "a review, which studies no one itself";
  if (DESIGN_PAPER.test(s.title ?? "")) return "describes how a trial will run, with no results";
  if (FEAR_TITLE.test(s.title ?? "") && !/fear|anxi|phobi|trauma/.test(plain(parsed.text ?? "")))
    return "measured learned fear, a model for anxiety, not the claimed gain";
  if (parsed.population === "healthy" && s.population !== "healthy people") return "in patients, and the claim is about healthy people";
  if (!s.treatment) {
    const name = parsed.compound?.name ?? "the compound";
    const names = parsed.compound ? [parsed.compound.name, ...(parsed.compound.aliases || [])].map(n => n.toLowerCase()) : [];
    return namesCompound(s.title ?? "", parsed.compound)
      ? `${name} was measured or blocked, not given` : `the title does not name ${name} as the treatment`;
  }
  const rungOk = !parsed.rung || (isCondition(parsed.population)
    ? s.rung !== null : rungIndex(s.rung) >= rungIndex(parsed.rung));
  if (!rungOk) return s.rung ? `measured ${RUNGS[rungIndex(s.rung)].label}, below the claimed ${RUNGS[rungIndex(parsed.rung)].label}`
    : "measured nothing on the ladder";
  if (!mentionsOutcome(parsed, s)) return "measured a different outcome";
  return null;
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
  if (parsed.vague) return { verdict: "not_a_factual_claim", reason: "The claim does not name a measurable outcome." };
  if (!parsed.compound) return { verdict: "no_evidence_found", verdictText: "No known compound in the claim",
    reason: "No compound on the list is named in the claim, so nothing was searched." };
  const relevant = relevantStudies(parsed, studies);
  const trials = relevant.filter(s => s.design === "randomised trial");
  // Only a clear win counts as support. A trial that reports a benefit on one
  // outcome and a null on the claimed one is a disagreement with itself.
  const pos = trials.filter(s => s.direction === "positive").length;
  const neg = trials.filter(s => s.direction === "no effect" || s.direction === "worse").length;
  const mixed = trials.filter(s => s.direction === "mixed").length;
  const also = mixed ? ` ${mixed} ${mixed === 1 ? "reports" : "report"} a benefit on another outcome and no effect on this one.` : "";
  if (pos > neg) return { verdict: "rct_supported", reason: `${pos} of ${plural(trials.length, "matching trial", "matching trials")} ${pos === 1 ? "reports" : "report"} a benefit on the claimed outcome, ${neg} found none.${also}` };
  if (neg > 0 && pos === neg) return { verdict: "contradicted", mixed: true, reason: `Trials disagree: ${neg} found no effect and ${pos} report a benefit, so the claim is not established.${also}` };
  if (neg > 0) return { verdict: "contradicted", reason: `${neg} of ${plural(trials.length, "matching trial", "matching trials")} found no effect on the claimed outcome, ${pos} report a benefit.${also}` };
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
  if (offTarget) out.push(`${plural(offTarget, "human record", "human records")} did not give ${parsed.compound.name} as the treatment, so ${offTarget === 1 ? "it does" : "they do"} not count.`);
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

// The ablation the page compares against: everything above, deciding from
// record counts instead of reading abstracts.
export function countVerdict(counts) {
  return counts.humanRct > 0 ? "rct_supported" : counts.human > 0 ? "human_uncontrolled"
    : counts.animal > 0 ? "animal_only" : "no_evidence_found";
}

export async function auditClaim(text, { compounds, compoundName, client = pubmedClient(), read = 8, countOnly = false } = {}) {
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
  if (countOnly) {
    const verdict = countVerdict(counts);
    return { claim: text, compound: parsed.compound.name, verdict, verdictText: VERDICT_TEXT[verdict], counts, studies: [], widened,
      reason: `Record counts only: ${counts.humanRct} human trials, ${counts.human} human records, ${counts.animal} animal.` };
  }
  const toRead = [...new Set([...(ids.humanRct || []), ...(ids.human || [])])].slice(0, read * 2);
  const studies = (await client.fetch(toRead)).map(r => describeStudy(r, parsed.compound, parsed));
  for (const s of studies) { s.why = whyNotCounted(parsed, s); s.counted = !s.why; }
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
