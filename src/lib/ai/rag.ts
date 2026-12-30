/**
 * Retrieval over the admin's knowledge base.
 *
 * A lexical ranker is the right size here: the corpus is small, it needs no embedding service or
 * extra key, and it degrades predictably. Scoring is BM25-shaped (term frequency saturation plus
 * inverse document frequency) with a bonus for an exact phrase match, so a query naming a policy
 * ranks that entry first while a broad query still surfaces something useful.
 *
 * Retrieval never throws: a missing table or empty corpus returns no entries, and the assistant
 * then answers from its deterministic facts instead.
 */
import { db } from "../db";
import type { AssistantRole } from "./config";

export const KNOWLEDGE_ROLES = ["shop", "builder", "both"] as const;
export type KnowledgeRole = (typeof KNOWLEDGE_ROLES)[number];

export type KnowledgeEntry = {
  id: number;
  role: KnowledgeRole;
  title: string;
  body: string;
  tags: string;
  createdAt: string;
  updatedAt: string;
};

export type KnowledgeInput = {
  role?: unknown;
  title?: unknown;
  body?: unknown;
  tags?: unknown;
};

const MAX_TITLE = 160;
const MAX_BODY = 6000;
const MAX_TAGS = 300;

const STOPWORDS = new Set([
  "a","an","and","are","as","at","be","but","by","can","do","does","for","from","how","i","if","in","is","it",
  "my","no","not","of","on","or","so","that","the","their","then","there","these","this","to","was","we","what",
  "when","where","which","who","why","will","with","you","your",
]);

export function tokenise(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, " ")
    .split(/\s+/)
    .map((token) => token.replace(/^['-]+|['-]+$/g, ""))
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

function normaliseRole(value: unknown): KnowledgeRole {
  return typeof value === "string" && (KNOWLEDGE_ROLES as readonly string[]).includes(value)
    ? (value as KnowledgeRole)
    : "both";
}

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function mapRow(row: Record<string, unknown>): KnowledgeEntry {
  return {
    id: Number(row.id),
    role: normaliseRole(row.role),
    title: String(row.title ?? ""),
    body: String(row.body ?? ""),
    tags: String(row.tags ?? ""),
    createdAt: String(row.created_at ?? ""),
    updatedAt: String(row.updated_at ?? ""),
  };
}

/** Entries visible to one assistant, newest first. */
export function listKnowledge(role?: AssistantRole): KnowledgeEntry[] {
  try {
    const rows = role
      ? db()
          .prepare("SELECT * FROM ai_knowledge WHERE role IN (?, 'both') ORDER BY id DESC")
          .all(role)
      : db().prepare("SELECT * FROM ai_knowledge ORDER BY id DESC").all();
    return (rows as Record<string, unknown>[]).map(mapRow);
  } catch {
    return [];
  }
}

/** Add an entry. Throws with a readable message when the title or body is missing. */
export function addKnowledge(input: KnowledgeInput): KnowledgeEntry {
  const title = clip(input.title, MAX_TITLE);
  const body = clip(input.body, MAX_BODY);
  if (!title) throw new Error("A title is required.");
  if (!body) throw new Error("Some content is required.");
  const result = db()
    .prepare("INSERT INTO ai_knowledge (role, title, body, tags) VALUES (?, ?, ?, ?)")
    .run(normaliseRole(input.role), title, body, clip(input.tags, MAX_TAGS));
  const id = Number(result.lastInsertRowid);
  const row = db().prepare("SELECT * FROM ai_knowledge WHERE id = ?").get(id) as Record<string, unknown>;
  return mapRow(row);
}

/** Remove an entry. Returns false when it did not exist. */
export function deleteKnowledge(id: number): boolean {
  if (!Number.isInteger(id) || id <= 0) return false;
  return db().prepare("DELETE FROM ai_knowledge WHERE id = ?").run(id).changes > 0;
}

export type ScoredKnowledge = KnowledgeEntry & { score: number };

/**
 * Rank entries for a query. k1 and b are the usual BM25 constants; the phrase bonus is
 * deliberately modest so it breaks ties rather than overriding term relevance.
 */
export function searchKnowledge(query: string, role: AssistantRole, limit = 4): ScoredKnowledge[] {
  const entries = listKnowledge(role);
  if (entries.length === 0) return [];
  const terms = [...new Set(tokenise(query))];
  if (terms.length === 0) return [];

  const documents = entries.map((entry) => {
    const haystack = `${entry.title} ${entry.title} ${entry.tags} ${entry.body}`;
    const tokens = tokenise(haystack);
    const frequencies = new Map<string, number>();
    for (const token of tokens) frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
    return { entry, tokens, frequencies, haystack: haystack.toLowerCase() };
  });

  const averageLength = documents.reduce((sum, document) => sum + document.tokens.length, 0) / documents.length || 1;
  const k1 = 1.2;
  const b = 0.75;
  const phrase = query.trim().toLowerCase();

  const scored = documents.map((document) => {
    let score = 0;
    for (const term of terms) {
      // Exact matches score in full. A longer query word also matches a document word that starts
      // with it ("return" against "returns", "returned"), at a discount, so a small corpus needs no
      // stemming table and a plural never loses its own entry.
      let frequency = document.frequencies.get(term) ?? 0;
      let matched = term;
      if (frequency === 0 && term.length >= 4) {
        for (const [token, count] of document.frequencies) {
          if (token.length > term.length && token.startsWith(term)) {
            frequency += count * 0.8;
            matched = token;
            break;
          }
        }
      }
      if (frequency === 0) continue;
      const containing = documents.filter((other) => {
        for (const token of other.frequencies.keys()) {
          if (token === matched || (term.length >= 4 && token.startsWith(term))) return true;
        }
        return false;
      }).length;
      const idf = Math.log(1 + (documents.length - containing + 0.5) / (containing + 0.5));
      const lengthNorm = 1 - b + b * (document.tokens.length / averageLength);
      score += idf * ((frequency * (k1 + 1)) / (frequency + k1 * lengthNorm));
    }
    if (phrase.length >= 4 && document.haystack.includes(phrase)) score += 0.75;
    return { ...document.entry, score: Number(score.toFixed(4)) };
  });

  return scored
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score || right.id - left.id)
    .slice(0, Math.max(1, Math.min(8, limit)));
}
