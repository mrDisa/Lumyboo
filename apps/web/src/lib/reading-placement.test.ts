import 'fake-indexeddb/auto';
import { readFile } from 'node:fs/promises';
import Dexie from 'dexie';
import { afterEach, expect, it, vi } from 'vitest';
import { LocalDatabase } from './db';
import type { Book, BookContent } from './books';
import catalog from '../data/catalog.json';
import { assessReading, questions, readingGuides, recommendReading, saveReadingProfile } from './reading-placement';
const books = catalog as Book[];
const stores: LocalDatabase[] = [];
function store(scope: 'guest' | `account:${string}` = 'guest') { const db = new LocalDatabase(`placement-${stores.length}`, scope); stores.push(db); return db; }
afterEach(async () => { vi.restoreAllMocks(); for (const db of stores) await db.delete(); stores.length = 0; });
it('derives an orientation from complete answers and requires the harder reading evidence', () => {
 expect(assessReading(questions.map(q => q.correct))).toEqual({ score: 6, band: 'independent' });
 expect(assessReading([-1,-1,-1,-1,-1,-1])).toEqual({ score: 0, band: 'start' });
 expect(assessReading([1,2,0,-1,-1,-1])).toEqual({ score: 3, band: 'supported' });
 expect(assessReading([1,2,0,2,0,0])).toEqual({ score: 5, band: 'supported' });
 for (const invalid of [[], [0,0,0,0,0], [1,2,0,2,1,3], [1,2,0,2,1,NaN]]) expect(() => assessReading(invalid)).toThrow();
});
it('uses result, interests and format and excludes unavailable or changed editions', () => {
 const base = { band: 'supported' as const, genre: '', format: 'any' as const };
 expect(recommendReading(books, base)[0].guide.difficulty).toBe('supported');
 expect(recommendReading(books, {...base, band:'independent'})[0].guide.difficulty).toBe('independent');
 expect(recommendReading(books, {...base, band:'independent', genre:'Философия'})[0].book.id).toBe('pg-621');
 expect(recommendReading(books, {...base, band:'independent', format:'stories'})[0].book.id).toBe('pg-1661');
 expect(recommendReading(books, {...base, band:'independent', length:'shorter'})[0].book.id).toBe('pg-1695');
 const changed = books.map(book => ({...book, version:'unreviewed'}));
 expect(recommendReading(changed,base)).toEqual([]);
 expect(recommendReading([],base)).toEqual([]);
 expect(recommendReading(books.map(book => ({...book, language:'ru'})),base)).toEqual([]);
});
it('ties every sample to an exact paragraph in the published full English edition', async () => {
 expect(new Set(readingGuides.map(guide=>guide.bookId)).size).toBe(readingGuides.length);
 for (const guide of readingGuides) {
  const book = books.find(book => book.id === guide.bookId)!;
  expect(book).toMatchObject({ version:guide.version, language:'en', kind:'full' });
  const content = JSON.parse(await readFile(new URL(`../../public/books/${guide.bookId}.json`, import.meta.url), 'utf8')) as BookContent;
  const paragraph = content.chapters[guide.chapter].paragraphs.find(p=>p.id === guide.paragraph);
  expect(paragraph?.text.startsWith(guide.sample)).toBe(true);
  const count = content.chapters.reduce((sum,ch) => sum + ch.paragraphs.reduce((total,p) => total + [...p.text.matchAll(/[A-Za-z]+(?:['’\-][A-Za-z]+)*/g)].length, 0), 0);
  expect(guide.wordCount).toBe(count);
  expect(guide.sample.length).toBeGreaterThan(80); expect(guide.reason.length).toBeGreaterThan(40);
 }
});
it('persists version, date, answers and preferences per owner without enqueueing sync', async () => {
 const guest = store(); const a = store('account:a'); const b = store('account:b');
 const answers = questions.map(q=>q.correct);
 const result = await saveReadingProfile(answers,'Детектив','stories',a);
 a.close(); await a.open();
 expect(await a.readingProfiles.get('reading')).toEqual(result);
 expect(result).toMatchObject({version:'reading-v1',score:6,band:'independent',genre:'Детектив',format:'stories',answers});
 expect(Number.isFinite(Date.parse(result.completedAt))).toBe(true);
 expect(await guest.readingProfiles.count()).toBe(0); expect(await b.readingProfiles.count()).toBe(0);
 expect(await a.outbox.count()).toBe(0);
});
it('preserves the prior result on invalid submission or failed storage', async () => {
 const db = store(); const old = await saveReadingProfile(questions.map(q=>q.correct),'','any',db);
 await expect(saveReadingProfile([],'','any',db)).rejects.toThrow();
 vi.spyOn(db.readingProfiles,'put').mockRejectedValue(new Error('disk failure'));
 await expect(saveReadingProfile([-1,-1,-1,-1,-1,-1],'','any',db)).rejects.toThrow();
 expect(await db.readingProfiles.get('reading')).toEqual(old);
});
it('adds the assessment store without changing vocabulary or the active review session', async () => {
 const db = store(); const old = new Dexie(db.name);
 old.version(10).stores({phrases:'id, bookId, [bookId+version]',reviewSessions:'id',reviewAnswers:'id, phraseId, reviewedAt',positions:'bookId'});
 const phrase = {id:'word',learningStatus:'learning',review:{version:'ladder-v1',level:2,dueAt:123}};
 const session = {id:'active',cursor:2,revealed:true,sessionId:'old-session'};
 await old.table('phrases').put(phrase); await old.table('reviewSessions').put(session); await old.table('positions').put({bookId:'book',chapter:2}); old.close();
 await db.open();
 expect(await db.phrases.get('word')).toEqual(phrase); expect(await db.reviewSessions.get('active')).toEqual(session);
 expect(await db.positions.get('book')).toMatchObject({chapter:2}); expect(await db.readingProfiles.count()).toBe(0);
});
