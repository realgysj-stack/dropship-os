/**
 * Controlled natural-language generation.
 *
 * The renderer turns a structured `Discourse` — an act, optional facts, an optional question and
 * an optional next step — into a reply that reads like a person wrote it, without ever stating
 * anything that was not handed to it. Curated openers and connectives are the only copy the module
 * owns, and they are chosen by a stable hash of the seed so the same input always renders the same
 * text. No randomness, no clock, no network, no dependency.
 *
 * Grounding is enforced, not assumed: every digit-bearing sentence is checked against the numbers
 * present in the supplied facts and question, and a sentence that carries an ungrounded number is
 * dropped rather than emitted.
 */

export type Act =
  | "answer"
  | "clarify"
  | "recommend"
  | "confirm"
  | "refuse"
  | "empathize"
  | "smalltalk"
  | "thanks"
  | "repair"
  | "handoff";

export type Fact = { label: string; value: string };

export type Discourse = {
  act: Act;
  lead?: string;
  facts?: Fact[];
  question?: string;
  nextStep?: string;
  seed?: string;
};

export type Rendered = { text: string; opener: string };

/**
 * Short opening sentences per act, in the voice of a helpful shop assistant. Deliberately plain:
 * no digits, no exclamation marks, no questions, so an opener can never break grounding or the
 * one-question rule.
 */
const OPENERS: Record<Act, string[]> = {
  answer: [
    "Here's what I have.",
    "Happy to help with that.",
    "Right, I can answer that.",
    "Let me set that out.",
  ],
  clarify: [
    "I want to get this right.",
    "Let me make sure I follow.",
    "Happy to narrow that down.",
    "Just so I check the right thing.",
  ],
  recommend: [
    "Here's what I'd suggest.",
    "A few options stand out.",
    "I think these are worth a look.",
    "Here's my pick.",
  ],
  confirm: [
    "That's all set.",
    "Consider it done.",
    "All confirmed on my side.",
    "That's sorted.",
  ],
  refuse: [
    "I can't do that one.",
    "That's not something I can help with.",
    "I have to be straight with you.",
    "I'd rather not guess here.",
  ],
  empathize: [
    "I'm sorry about that.",
    "That sounds frustrating.",
    "I understand, and that's fair.",
    "Thanks for telling me.",
  ],
  smalltalk: [
    "Lovely to hear from you.",
    "Happy to chat.",
    "Good to see you.",
    "Thanks for saying hello.",
  ],
  thanks: ["Happy to help.", "You're welcome.", "Glad that helped.", "Any time."],
  repair: [
    "You're right, I missed that.",
    "Fair point, let me try again.",
    "Sorry about that, I'll put it right.",
    "My mistake, let me have another go.",
  ],
  handoff: [
    "Of course, I'll pass this on.",
    "I'll get a person onto this.",
    "Let me hand this to the team.",
    "I'll bring in someone who can help.",
  ],
};

/**
 * Sentence-initial connectives per act, used to introduce a supplied next step. Each ends with a
 * comma so it can lead a clause cleanly.
 */
const CONNECTIVES: Record<Act, string[]> = {
  answer: ["From there,", "After that,", "Next,", "Beyond that,"],
  clarify: ["Once I know that,", "From there,", "Then,", "With that,"],
  recommend: ["From there,", "If you like,", "After that,", "On top of that,"],
  confirm: ["From there,", "After that,", "Next,", "Then,"],
  refuse: ["Instead,", "Failing that,", "Beyond that,", "In the meantime,"],
  empathize: ["From there,", "When you're ready,", "After that,", "Then,"],
  smalltalk: ["Anyway,", "Either way,", "In any case,", "Meanwhile,"],
  thanks: ["From there,", "Either way,", "When you're ready,", "After that,"],
  repair: ["From here,", "So,", "With that,", "Then,"],
  handoff: ["From there,", "After that,", "Meanwhile,", "In the meantime,"],
};

/**
 * FNV-1a 32-bit with a final avalanche mix, so short seeds that differ by one character still land
 * in different buckets. Stable across runs and platforms, so variation never drifts.
 */
function hash32(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Deterministically choose one entry, preferring entries not in `recent`. If every entry is
 * exhausted the choice repeats, still by the same hash so it stays reproducible.
 */
function pick(items: string[], seed: string, recent: string[] = []): string {
  const fresh = items.filter((item) => !recent.includes(item));
  const pool = fresh.length > 0 ? fresh : items;
  return pool[hash32(seed) % pool.length];
}

function ensureTerminated(sentence: string): string {
  const trimmed = sentence.trim();
  if (trimmed === "") return trimmed;
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/** Lowercase a leading capital only when it is ordinary sentence casing, never an acronym or "I". */
function decapitalise(text: string): string {
  if (text.length === 0) return text;
  const first = text[0];
  const second = text[1];
  if (first !== first.toUpperCase() || first === first.toLowerCase()) return text;
  // "I" is a pronoun, not sentence casing: "I will email you" must stay capitalised.
  if (first === "I") return text;
  if (second === undefined || second !== second.toLowerCase()) return text;
  return first.toLowerCase() + text.slice(1);
}

export function joinList(items: string[], conjunction: "and" | "or" = "and"): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} ${conjunction} ${items[1]}`;
  // Oxford comma for three or more.
  return `${items.slice(0, -1).join(", ")}, ${conjunction} ${items[items.length - 1]}`;
}

export function pluralise(count: number, singular: string, plural?: string): string {
  const many = plural ?? `${singular}s`;
  const word = Math.abs(count) === 1 ? singular : many;
  return `${count} ${word}`;
}

export function money(cents: number): string {
  const rounded = Math.round(cents);
  const sign = rounded < 0 ? "-" : "";
  const absolute = Math.abs(rounded);
  const dollars = Math.floor(absolute / 100);
  const remainder = absolute % 100;
  const grouped = String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}$${grouped}.${String(remainder).padStart(2, "0")}`;
}

/** Numeric tokens in a piece of text, e.g. "$129.00" -> ["129.00"], "3-5 days" -> ["3", "5"]. */
function numericTokens(text: string): string[] {
  return text.match(/\d+(?:[.,]\d+)*/g) ?? [];
}

/**
 * Split into sentences for the grounding check. Terminal punctuation followed by whitespace (or
 * the end of the text) ends a sentence, so a decimal point never splits one.
 */
function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== "");
}

/**
 * Grounding self-check. Returns every sentence in `text` that carries a number not present in the
 * supplied `sources` (the facts and question, plus any lead or next step). An empty array means
 * every number in the output was handed in. It never throws.
 */
export function ungroundedSentences(text: string, sources: string[]): string[] {
  const allowed = new Set<string>();
  for (const source of sources) {
    for (const token of numericTokens(source)) allowed.add(token);
  }
  return splitSentences(text).filter((sentence) =>
    numericTokens(sentence).some((token) => !allowed.has(token)),
  );
}

function collectSources(d: Discourse): string[] {
  const sources: string[] = [];
  if (d.lead) sources.push(d.lead);
  for (const fact of d.facts ?? []) {
    sources.push(fact.label, fact.value);
  }
  if (d.question) sources.push(d.question);
  if (d.nextStep) sources.push(d.nextStep);
  return sources;
}

/** Facts as a single clause, joined with the Oxford-comma list so several read as one sentence. */
function renderFacts(facts: Fact[]): string {
  if (facts.length === 0) return "";
  const chunks = facts.map((fact, index) =>
    index === 0 ? `${fact.label}: ${fact.value}` : `${decapitalise(fact.label)}: ${fact.value}`,
  );
  return ensureTerminated(joinList(chunks));
}

function resolveOpener(d: Discourse, recent: string[]): string {
  if (d.lead && d.lead.trim() !== "") return ensureTerminated(d.lead);
  const seed = `${d.act}:${d.seed ?? ""}`;
  return pick(OPENERS[d.act], seed, recent);
}

/** Keep at most one question mark: the first question stands, later marks become full stops. */
function capQuestions(text: string): string {
  let seen = false;
  return text.replace(/\?/g, () => {
    if (seen) return ".";
    seen = true;
    return "?";
  });
}

/** No exclamation marks, no doubled full stops, no floating spaces before punctuation. */
function tidy(text: string): string {
  return text
    .replace(/!/g, ".")
    .replace(/([.!?])\s*\./g, "$1")
    .replace(/\s+([.!?,])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function render(d: Discourse, recent: string[] = []): Rendered {
  const act = d.act;
  const seed = `${act}:${d.seed ?? ""}`;
  const opener = resolveOpener(d, recent);
  const sources = collectSources(d);
  const sentences: string[] = [opener];

  const facts = d.facts ?? [];
  const factSentence = renderFacts(facts);
  if (factSentence) sentences.push(factSentence);

  if (act === "refuse" && facts.length === 0 && !d.nextStep && !d.question) {
    sentences.push("I won't guess at something I can't confirm.");
  }

  if (d.nextStep) {
    const connective = pick(CONNECTIVES[act], `${seed}:next`);
    sentences.push(ensureTerminated(`${connective} ${decapitalise(d.nextStep.trim())}`));
  }

  const question =
    d.question ?? (act === "clarify" ? "Could you tell me a little more about what you're after?" : undefined);
  if (question && question.trim() !== "") {
    const trimmed = question.trim();
    sentences.push(/[.!?]$/.test(trimmed) ? trimmed : `${trimmed}?`);
  }

  const grounded = sentences.filter((sentence) => ungroundedSentences(sentence, sources).length === 0);
  const text = tidy(capQuestions(grounded.join(" ")));

  return { text, opener };
}
