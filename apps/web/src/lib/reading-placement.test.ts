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
it('uses evidence across levels and skills without letting difficult guesses hide foundation gaps', () => {
 const all = questions.map(q=>q.correct);
 expect(questions).toHaveLength(30);
 expect(assessReading(all)).toMatchObject({score:30,level:'C1',band:'independent',uneven:false});
 expect(assessReading(all.map(()=>-1))).toMatchObject({score:0,level:'pre-A1',band:'start'});
 for (const [level,count] of [['A1',6],['A2',12],['B1',18],['B2',24]] as const) {
  expect(assessReading(all.map((answer,i)=>i<count?answer:-1)).level).toBe(level);
 }
 const uneven = [...all]; uneven[0]=-1;uneven[1]=-1;
 expect(assessReading(uneven)).toMatchObject({score:28,level:'pre-A1',uneven:true});
 const near = all.map((answer,i)=>i<12?answer:-1); near[0]=-1;near[6]=-1;
 expect(assessReading(near).level).toBe('A2');
 for (const invalid of [[],all.slice(1),all.map((answer,i)=>i===0?4:answer),all.map((answer,i)=>i===0?NaN:answer)]) expect(()=>assessReading(invalid)).toThrow();
});
it('uses result, interests and format and excludes unavailable or changed editions', () => {
 const base = { version: 'reading-v1' as const, band: 'supported' as const, genre: '', format: 'any' as const };
 expect(recommendReading(books, base)[0].guide.difficulty).toBe('supported');
 expect(recommendReading(books, {...base, band:'independent'})[0].guide.difficulty).toBe('independent');
 expect(recommendReading(books, {...base, band:'independent', genre:'Философия'})[0].book.id).toBe('pg-621');
 expect(recommendReading(books, {...base, band:'independent', format:'stories'})[0].guide.format).toBe('stories');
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
 expect(result).toMatchObject({version:'reading-v2',score:30,level:'C1',band:'independent',genre:'Детектив',format:'stories',answers});
 expect(Number.isFinite(Date.parse(result.completedAt))).toBe(true);
 expect(await guest.readingProfiles.count()).toBe(0); expect(await b.readingProfiles.count()).toBe(0);
 expect(await a.outbox.count()).toBe(0);
});
it('preserves the prior result on invalid submission or failed storage', async () => {
 const db = store(); const old = await saveReadingProfile(questions.map(q=>q.correct),'','any',db);
 await expect(saveReadingProfile([],'','any',db)).rejects.toThrow();
 vi.spyOn(db.readingProfiles,'put').mockRejectedValue(new Error('disk failure'));
 await expect(saveReadingProfile(questions.map(()=>-1),'','any',db)).rejects.toThrow();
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

it('prioritizes level over interests, and labels harder originals instead of calling them a match', () => {
 const base = { version:'reading-v2' as const, level:'B2' as const, band:'independent' as const, genre:'Философия',format:'continuous' as const,length:'longer' as const };
 const result = recommendReading(books,base);
 expect(result.every(row=>!row.tooHard && row.guide.minLevel==='B2')).toBe(true);
 expect(recommendReading(books,{...base,level:'pre-A1'}).every(row=>row.tooHard)).toBe(true);
 expect(recommendReading(books,{...base,level:'C1'})[0].book.id).toBe('pg-621');
});
it('has balanced, complete evidence at each target level and never awards C2', () => {
 for (const level of ['A1','A2','B1','B2','C1']) {
  const block = questions.filter(q=>q.level===level);
  expect(block).toHaveLength(6);
  for(const skill of ['Лексика','Грамматика','Понимание текста']) expect(block.filter(q=>q.skill===skill)).toHaveLength(2);
  for(const question of block) { expect(question.options).toHaveLength(4);expect(new Set(question.options).size).toBe(4); expect(question.correct).toBeGreaterThanOrEqual(0);expect(question.correct).toBeLessThan(4);expect(question.explanation.length).toBeGreaterThan(15); }
 }
 expect(assessReading(questions.map(q=>q.correct)).level).toBe('C1');
});
it('resumes owner-specific drafts and atomically finishes without losing the previous result on failure', async () => {
 const { saveReadingDraft, placementVersion } = await import('./reading-placement');
 const a=store('account:a'), b=store('account:b');
 const old=await saveReadingProfile(questions.map(()=>-1),'','any',a);
 const draft={ id:'active' as const,version:placementVersion,answers:questions.map(q=>q.correct),step:30,selfLevel:'B2' as const,genre:'',format:'any' as const,length:'any' as const };
 await saveReadingDraft(draft,a);a.close();await a.open();
 expect(await a.readingDrafts.get('active')).toEqual(draft);expect(await b.readingDrafts.count()).toBe(0);
 const fail=()=>{throw new Error('disk failure');};a.readingDrafts.hook('deleting',fail);
 await expect(saveReadingProfile(draft.answers,'','any',a,'any','B2')).rejects.toThrow('disk failure');
 a.readingDrafts.hook('deleting').unsubscribe(fail);
 expect(await a.readingProfiles.get('reading')).toEqual(old);expect(await a.readingDrafts.get('active')).toEqual(draft);
 const result=await saveReadingProfile(draft.answers,'','any',a,'any','B2');
 expect(result).toMatchObject({level:'C1',selfLevel:'B2'});expect(await a.readingDrafts.count()).toBe(0);expect(await a.outbox.count()).toBe(0);
});
it('preserves v11 results without inventing a CEFR level during upgrade', async () => {
 const { profileLabel, profileLevel }=await import('./reading-placement');
 const db=store();const old=new Dexie(db.name);
 old.version(11).stores({readingProfiles:'id',positions:'bookId',phrases:'id'});
 const previous={id:'reading' as const,version:'reading-v1' as const,completedAt:'2026-12-01T10:00:00Z',answers:[1,2,0,2,1,0],score:6,band:'independent' as const,genre:'',format:'any' as const};
 await old.table('readingProfiles').put(previous);await old.table('positions').put({bookId:'book',chapter:2});old.close();await db.open();
 expect(await db.readingProfiles.get('reading')).toEqual(previous);expect(profileLevel(previous)).toBeUndefined();expect(profileLabel(previous)).toBe('Прежняя короткая оценка');expect(await db.readingDrafts.count()).toBe(0);expect(await db.positions.get('book')).toMatchObject({chapter:2});
});

it('shows a single book level without a repeated range and respects edition changes', async()=>{
 const { bookLevelLabel }=await import('./reading-placement');
 const book=books.find(book=>book.id==='pg-1342')!;
 expect(bookLevelLabel(book)).toBe('C1');expect(bookLevelLabel({...book,version:'changed'})).toBeUndefined();
});

it('offers a complete short B1 story before harder classics while preserving the pre-A1 gap', () => {
 const base = {version:'reading-v2' as const,level:'B1' as const,band:'supported' as const,genre:'Философия',format:'continuous' as const,length:'longer' as const};
 const first = recommendReading(books,base)[0];
 expect(first.guide.minLevel).toBe('B1'); expect(first.tooHard).toBe(false);
 expect(first.guide.wordCount).toBeLessThan(1500);
 for (const level of ['pre-A1'] as const) expect(recommendReading(books,{...base,level}).every(row=>row.tooHard)).toBe(true);
});


it('matches a short supported A2 story ahead of B1 originals regardless of other preferences', () => {
 const profile = {version:'reading-v2' as const,level:'A2' as const,band:'supported' as const,genre:'Философия',format:'continuous' as const,length:'longer' as const};
 const result = recommendReading(books,profile);
 expect(result[0].book.id).toBe('pg-14848'); expect(result[0].tooHard).toBe(false);
 expect(result[0].guide.wordCount).toBeLessThan(400);
 expect(result.slice(1)).toHaveLength(2); expect(result.slice(1).every(row=>row.guide.minLevel==='A1' && !row.tooHard)).toBe(true);
 const a1 = recommendReading(books,{...profile,level:'A1'});
 expect(a1.slice(0,2).map(row=>row.book.id)).toEqual(['bd-a-beautiful-day','bd-a-very-busy-day']);
 expect(a1.slice(0,2).every(row=>!row.tooHard)).toBe(true);
 expect(a1[0].guide.wordCount).toBe(126);
});


it('publishes the ten narratives with source terms and keeps modern publisher matter outside the story', async()=>{
 for(const id of ['pg-14407','pg-14814','pg-14837','pg-14220','pg-15077','pg-14877','pg-14872','pg-15137','pg-14797','pg-15234']) {
  expect(books.find(book=>book.id===id)).toMatchObject({kind:'full',language:'en',originalLanguage:'en'});
  const content=JSON.parse(await readFile(new URL(`../../public/books/${id}.json`,import.meta.url),'utf8'));
  const text=content.chapters.flatMap((c:{paragraphs:{text:string}[]})=>c.paragraphs.map(p=>p.text)).join(' ');
  expect(text).not.toContain('Penguin Books Ltd');expect(text).not.toContain('This impression 1986');
  expect(content.sourceLicense.terms.length).toBeGreaterThan(10000);
  expect(readingGuides.find(guide=>guide.bookId===id)?.minLevel).toMatch(/^B[12]$/);
 }
});

it('keeps the first A1 text complete and credits every Book Dash creator', async()=>{
 const book=books.find(book=>book.id==='bd-a-very-busy-day')!;
 expect(book).toMatchObject({kind:'full',language:'en',originalLanguage:'en',cover:40});
 const content=JSON.parse(await readFile(new URL('../../public/books/bd-a-very-busy-day.json',import.meta.url),'utf8'));
 const paragraphs=content.chapters[0].paragraphs;
 expect(paragraphs).toHaveLength(11);
 expect(paragraphs[0].text).toBe('Today is a very busy day! Mama and I have lots of things to do and see.');
 expect(paragraphs.at(-1).text).toBe('Back at home, in our quiet house, I take out the special gift that Mama bought just for me!');
 expect(paragraphs[6].text).toBe('Hello! Bonjour! Ola! Jambo!');
 expect(content.sourceLicense.notice).toBe(book.sourceNotice);
 for(const name of ['Chisanga Mukuka','El Marto','Christian Mokuba','Joey Kok','https://creativecommons.org/licenses/by/4.0/','illustrations']) expect(content.sourceLicense.notice).toContain(name);
});
