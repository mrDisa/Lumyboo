import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, expect, it } from 'vitest';
import { LocalDatabase, savePosition, toggleBookmark } from './db';
import { pickPhrase, pickWord, savePhrase, findPhrases, phraseLearningStatus, setPhraseLearningStatus } from './reader-phrases';

const stores: LocalDatabase[] = [];
function store(scope: 'guest' | `account:${string}` = 'guest') {
 const db = new LocalDatabase(`phrases-test-${stores.length}`, scope); stores.push(db); return db;
}
afterEach(async () => { for (const db of stores) await db.delete(); stores.length = 0; });
it('keeps apostrophes and hyphens, excluding surrounding punctuation', () => {
 for (const word of ["don't", 'mother-in-law', 'Alice’s', 'well‑known']) {
  const text = `“${word},” she said.`;
  expect(pickWord(text, 2, 'p')).toMatchObject({ text: word, start: 1, end: 1 + word.length });
 }
 expect(pickWord('hello, world', 5, 'p')).toBeNull();
 expect(pickWord('hello, world', 6, 'p')).toBeNull();
});
it('retains multiword expressions and the exact original offsets and context', () => {
 const text = 'She would “give up,” but could figure out a way.';
 const start = text.indexOf('“'); const end = text.indexOf('”') + 1;
 expect(pickPhrase(text, start, end, 'p')).toEqual({ paragraph: 'p', start: 11, end: 18, text: 'give up', context: text });
 expect(pickPhrase(text, text.indexOf('figure'), text.indexOf(' a way'), 'p')?.text).toBe('figure out');
 expect(pickPhrase(text, -1, 9, 'p')).toBeNull();
 expect(pickPhrase('a'.repeat(161), 0, 161, 'p')).toBeNull();
});
it('saves once under concurrent taps and survives reopening with position and bookmarks', async () => {
 const db = store();
 const value = { ...pickWord('She gave up.', 5, 'p')!, bookId: 'book', version: '1', chapter: 0 };
 const position = { bookId: 'book', version: '1', chapter: 0, paragraph: 'p', offset: .5, updatedAt: '2026-12-01T12:00:00Z' };
 await savePosition(position, db); await toggleBookmark(position, 'Chapter 1', db);
 const [first, repeated] = await Promise.all([savePhrase(value, db), savePhrase(value, db)]);
 expect(first).toEqual(repeated); expect(await db.phrases.count()).toBe(1);
 db.close(); await db.open();
 expect(await db.phrases.get(first.id)).toEqual(first);
 expect(await db.positions.get('book')).toEqual(position); expect(await db.bookmarks.count()).toBe(1);
 // Local phrase writes never enter the unrelated account sync protocol.
 expect(await db.outbox.count()).toBe(2);
 await db.phrases.delete(first.id); expect(await db.phrases.count()).toBe(0);
});
it('keeps meanings/occurrences, editions, guest and accounts separate', async () => {
 const guest = store(); const a = store('account:a'); const b = store('account:b');
 const base = { ...pickWord('bank by the river bank', 0, 'p')!, bookId: 'book', version: '1', chapter: 0 };
 await savePhrase(base, guest);
 await savePhrase({ ...base, ...pickWord(base.context, 18, 'p')! }, guest);
 await savePhrase({ ...base, version: '2' }, guest);
 expect(await guest.phrases.count()).toBe(3);
 expect(await a.phrases.count()).toBe(0); expect(await b.phrases.count()).toBe(0);
 await savePhrase(base, a); expect(await a.phrases.count()).toBe(1); expect(await b.phrases.count()).toBe(0);
 await expect(savePhrase({ ...base, text: 'wrong' }, guest)).rejects.toThrow();
 expect(await guest.phrases.count()).toBe(3);
});
it('upgrades v8 without changing previous reading data', async () => {
 const db = store(); const old = new Dexie(db.name);
 old.version(8).stores({ positions: 'bookId', bookmarks: 'id, bookId', settings: 'id', phrases: null });
 const position = { bookId: 'old', version: '1', chapter: 2, paragraph: 'p', offset: .2, updatedAt: '2026-12-01T12:00:00Z' };
 await old.table('positions').put(position); await old.table('bookmarks').put({ ...position, id: 'b', label: 'Old' });
 await old.table('settings').put({ id: 'local', theme: 'dark' }); old.close();
 await db.open();
 expect(await db.positions.get('old')).toEqual(position); expect(await db.bookmarks.count()).toBe(1);
 expect(await db.settings.get('local')).toMatchObject({ theme: 'dark' }); expect(await db.phrases.count()).toBe(0);
});

it('finds words, Russian translations and books without merging occurrences', async () => {
 const { findPhrases } = await import('./reader-phrases');
 const db = store();
 const first = await savePhrase({ ...pickWord('A bank by the river.', 2, 'p')!, bookId: 'river', version: '1', chapter: 0 }, db);
 const second = await savePhrase({ ...pickWord('The bank is open.', 4, 'q')!, bookId: 'money', version: '1', chapter: 0 }, db);
 const rows = [{ ...first, translated: { translation: 'берег' } as NonNullable<typeof first.translated> }, second];
 const books = [{ id: 'river', title: 'River Stories', author: 'Writer' }, { id: 'money', title: 'Money', author: 'Other' }];
 expect(findPhrases(rows, ' BANK ', books)).toHaveLength(2);
 expect(findPhrases(rows, 'БЕРЕГ', books).map(row => row.id)).toEqual([first.id]);
 expect(findPhrases(rows, 'stories', books).map(row => row.id)).toEqual([first.id]);
 expect(findPhrases(rows, 'Other', books).map(row => row.id)).toEqual([second.id]);
 expect(findPhrases(rows, 'unknown', books)).toEqual([]);
});

it('only returns to a phrase in the matching book, edition and exact paragraph', async () => {
 const { phraseMatchesContent } = await import('./reader-phrases');
 const db = store();
 const row = await savePhrase({ ...pickWord('The bank is open.', 4, 'q')!, bookId: 'money', version: '1', chapter: 0 }, db);
 const content = { id: 'money', version: '1', chapters: [{ id: 'c', title: 'Chapter', paragraphs: [{ id: 'q', text: row.context }] }] };
 expect(phraseMatchesContent(row, content)).toBe(true);
 for (const changed of [{ bookId: 'other' }, { version: '2' }, { chapter: 1 }, { paragraph: 'missing' }, { context: 'Different bank.' }, { text: 'wrong' }]) {
  expect(phraseMatchesContent({ ...row, ...changed }, content)).toBe(false);
 }
});

it('keeps old entries neutral and filters learning status together with search', async () => {
 const db = store();
 const first = await savePhrase({ ...pickWord('A river bank.', 8, 'p')!, bookId: 'book', version: '1', chapter: 0 }, db);
 const second = await savePhrase({ ...pickWord('A bright day.', 2, 'q')!, bookId: 'book', version: '1', chapter: 0 }, db);
 expect(phraseLearningStatus(first)).toBe('saved');
 await setPhraseLearningStatus(first.id, 'learning', db);
 const rows = await db.phrases.toArray();
 expect(findPhrases(rows, 'BANK', [], 'learning').map(row => row.id)).toEqual([first.id]);
 expect(findPhrases(rows, 'day', [], 'learning')).toEqual([]);
 expect(findPhrases(rows, '', [], 'saved').map(row => row.id)).toEqual([second.id]);
 expect(findPhrases(rows, '', [], 'known')).toEqual([]);
});

it('persists status without overwriting context, scopes, or later saves and never resurrects deleted words', async () => {
 const guest = store(); const account = store('account:a');
 const value = { ...pickWord('A river bank.', 8, 'p')!, bookId: 'book', version: '1', chapter: 0 };
 const row = await savePhrase(value, guest);
 await savePhrase(value, account);
 await setPhraseLearningStatus(row.id, 'known', guest);
 expect(await savePhrase(value, guest)).toEqual({ ...row, learningStatus: 'known' });
 guest.close(); await guest.open();
 expect(await guest.phrases.get(row.id)).toEqual({ ...row, learningStatus: 'known' });
 expect(phraseLearningStatus((await account.phrases.get(row.id))!)).toBe('saved');
 await setPhraseLearningStatus(row.id, 'saved', guest);
 expect(phraseLearningStatus((await guest.phrases.get(row.id))!)).toBe('saved');
 expect(await guest.outbox.count()).toBe(0);
 await guest.phrases.delete(row.id);
 await expect(setPhraseLearningStatus(row.id, 'learning', guest)).rejects.toThrow('удалена');
 expect(await guest.phrases.count()).toBe(0);
});

it('keeps a personal translation through reload and review without merging meanings or writing another scope', async () => {
 const { saveManualTranslation } = await import('./reader-phrases');
 const { reviewAvailability, actOnReview, startReview } = await import('./vocabulary-review');
 const guest = store(); const account = store('account:a');
 const value = { ...pickWord('A river bank.', 8, 'p')!, bookId: 'book', version: '1', chapter: 0 };
 const row = await savePhrase(value, guest);
 const other = await savePhrase({ ...value, paragraph: 'q' }, guest);
 await savePhrase(value, account);
 await setPhraseLearningStatus(row.id, 'learning', guest);
 await saveManualTranslation(row.id, '  берег  ', guest);
 guest.close(); await guest.open();
 expect(await guest.phrases.get(row.id)).toMatchObject({ ...row, learningStatus: 'learning', translated: { translation: 'берег', provider: 'manual-v1', sentence: row.context } });
 expect((await guest.phrases.get(other.id))!.translated).toBeUndefined();
 expect((await account.phrases.get(row.id))!.translated).toBeUndefined();
 expect((await reviewAvailability(guest)).queue).toEqual([{ phraseId: row.id, retry: false }]);
 const session = await startReview(guest);
 await actOnReview(guest, session.sessionId, 0, 'reveal');
 await actOnReview(guest, session.sessionId, 0, 'remember');
 const reviewed = (await guest.phrases.get(row.id))!;
 await saveManualTranslation(row.id, 'побережье', guest);
 expect((await guest.phrases.get(row.id))!.review).toEqual(reviewed.review);
 expect(await guest.outbox.count()).toBe(0);
 await expect(saveManualTranslation(row.id, '  ', guest)).rejects.toThrow();
 await expect(saveManualTranslation(row.id, 'a'.repeat(4001), guest)).rejects.toThrow();
 expect((await guest.phrases.get(row.id))!.translated!.translation).toBe('побережье');
 await guest.phrases.delete(row.id);
 await expect(saveManualTranslation(row.id, 'берег', guest)).rejects.toThrow('удалена');
 expect(await guest.phrases.get(row.id)).toBeUndefined();
});

it('normalizes a supplied dictionary form, searches it and preserves separate contexts and scopes', async () => {
 const { normalizeLemma, savePhraseLemma, saveManualTranslation } = await import('./reader-phrases');
 const guest = store(); const account = store('account:a');
 const value = { ...pickPhrase('She gave up.', 4, 11, 'p')!, bookId: 'book', version: '1', chapter: 0 };
 const row = await savePhrase(value, guest);
 const other = await savePhrase({ ...value, paragraph: 'q' }, guest);
 await savePhrase(value, account);
 await saveManualTranslation(row.id, 'сдалась', guest);
 await setPhraseLearningStatus(row.id, 'learning', guest);
 const before = (await guest.phrases.get(row.id))!;
 await savePhraseLemma(row.id, '  GIVE   UP  ', guest);
 guest.close(); await guest.open();
 expect(await guest.phrases.get(row.id)).toEqual({ ...before, lemma: 'give up' });
 expect(findPhrases(await guest.phrases.toArray(), 'give up', []).map(row => row.id)).toEqual([row.id]);
 expect(findPhrases(await guest.phrases.toArray(), 'gave up', [])).toHaveLength(2);
 expect((await guest.phrases.get(other.id))!.lemma).toBeUndefined();
 expect((await account.phrases.get(row.id))!.lemma).toBeUndefined();
 expect(normalizeLemma('  DON’T  ')).toBe("don't");
 expect(normalizeLemma('well‑known')).toBe('well-known');
 for (const invalid of ['слово', 'give/up', 'a'.repeat(161)]) await expect(savePhraseLemma(row.id, invalid, guest)).rejects.toThrow();
 expect((await guest.phrases.get(row.id))!.lemma).toBe('give up');
 await savePhraseLemma(row.id, ' ', guest);
 expect((await guest.phrases.get(row.id))!.lemma).toBeUndefined();
 expect(await guest.outbox.count()).toBe(0);
 await guest.phrases.delete(row.id);
 await expect(savePhraseLemma(row.id, 'give up', guest)).rejects.toThrow('удалена');
 expect(await guest.phrases.get(row.id)).toBeUndefined();
});
