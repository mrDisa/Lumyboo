import type { BookContent, Book } from './books';
import type { LocalDatabase } from './db';
import { isPhraseTranslation, type PhraseTranslation } from './translation';

export interface TextPick { paragraph: string; start: number; end: number; text: string; context: string }
export type PhraseLearningStatus = 'saved' | 'learning' | 'known';
export interface SavedPhrase extends TextPick {
 id: string; bookId: string; version: string; chapter: number; createdAt: string;
 translated?: PhraseTranslation;
 learningStatus?: PhraseLearningStatus;
 review?: import('./vocabulary-review').PhraseReviewState;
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

export async function savePhraseTranslation(value: Omit<SavedPhrase, 'id' | 'createdAt' | 'translated'>, translated: PhraseTranslation, store: LocalDatabase, signal?: AbortSignal) {
 if (!isPhraseTranslation(translated) || translated.text !== value.text || !value.context.replace(/\s+/g,' ').includes(translated.sentence)) throw new Error('Перевод не соответствует выбранной фразе.');
 return store.transaction('rw', store.phrases, async () => {
  signal?.throwIfAborted();
  const original = await savePhrase(value,store);
  signal?.throwIfAborted();
  const row = { ...original, translated };
  await store.phrases.put(row);
  return row;
 });
}

// Missing status keeps older entries in the neutral saved collection.
export function phraseLearningStatus(row: SavedPhrase): PhraseLearningStatus {
 return row.learningStatus === 'learning' || row.learningStatus === 'known' ? row.learningStatus : 'saved';
}
export async function setPhraseLearningStatus(id: string, status: PhraseLearningStatus, store: LocalDatabase) {
 if (!['saved', 'learning', 'known'].includes(status)) throw new Error('Неизвестный статус слова.');
 const count = await store.phrases.update(id, { learningStatus: status });
 if (!count) throw new Error('Запись уже удалена. Обнови словарь.');
}
export function findPhrases(rows: SavedPhrase[], query: string, books: Pick<Book, 'id' | 'title' | 'author'>[], status: 'all' | PhraseLearningStatus = 'all') {
 const needle = query.trim().toLocaleLowerCase();
 return rows.filter(row => {
  if (status !== 'all' && phraseLearningStatus(row) !== status) return false;
  const book = books.find(book => book.id === row.bookId);
  return [row.text, row.context, row.translated?.translation, book?.title, book?.author].some(value => value?.toLocaleLowerCase().includes(needle));
 }).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}

export function phraseMatchesContent(row: SavedPhrase, content: BookContent) {
 return row.bookId === content.id && row.version === content.version &&
  content.chapters[row.chapter]?.paragraphs.some(p => p.id === row.paragraph && p.text === row.context) === true &&
  row.context.slice(row.start, row.end) === row.text;
}
