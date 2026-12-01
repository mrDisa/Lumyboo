import type { LocalDatabase } from './db';

export interface TextPick { paragraph: string; start: number; end: number; text: string; context: string }
export interface SavedPhrase extends TextPick {
 id: string; bookId: string; version: string; chapter: number; createdAt: string;
}
// Keep offsets in UTF-16, the same units as DOM Range and string.slice.
const wordPattern = /[A-Za-z]+(?:['’\-‐‑][A-Za-z]+)*/g;
export function pickWord(text: string, offset: number, paragraph: string): TextPick | null {
 for (const match of text.matchAll(wordPattern)) {
  const start = match.index; const end = start + match[0].length;
  if (offset >= start && offset < end) return pickPhrase(text, start, end, paragraph);
 }
 return null;
}
export function pickPhrase(text: string, from: number, to: number, paragraph: string): TextPick | null {
 if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to > text.length || from >= to) return null;
 const raw = text.slice(from, to);
 const first = raw.search(/[A-Za-z]/); const last = raw.search(/[A-Za-z][^A-Za-z]*$/);
 if (first < 0 || last < first) return null;
 const start = from + first; const end = from + last + 1;
 const phrase = text.slice(start, end);
 if (phrase.length > 160 || /\n\s*\n/.test(phrase)) return null;
 // A paragraph snapshot avoids cutting sentences at abbreviations or initials.
 return { paragraph, start, end, text: phrase, context: text };
}
export function phraseId(value: Pick<SavedPhrase, 'bookId' | 'version' | 'chapter' | 'paragraph' | 'start' | 'end'>) {
 return JSON.stringify([value.bookId, value.version, value.chapter, value.paragraph, value.start, value.end]);
}
export async function savePhrase(value: Omit<SavedPhrase, 'id' | 'createdAt'>, store: LocalDatabase) {
 const verified = pickPhrase(value.context, value.start, value.end, value.paragraph);
 if (!verified || verified.text !== value.text || verified.start !== value.start || verified.end !== value.end) throw new Error('Выдели слово или короткую фразу из текста.');
 const id = phraseId(value);
 return store.transaction('rw', store.phrases, async () => {
  const existing = await store.phrases.get(id);
  if (existing) return existing;
  const row: SavedPhrase = { ...value, id, createdAt: new Date().toISOString() };
  await store.phrases.add(row);
  return row;
 });
}
