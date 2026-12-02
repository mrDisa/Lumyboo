import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, expect, it } from 'vitest';
import { LocalDatabase } from './db';
import { pickWord, savePhrase, setPhraseLearningStatus } from './reader-phrases';
import { actOnReview, nextReview, reviewAvailability, reviewVersion, startReview } from './vocabulary-review';
const stores: LocalDatabase[] = [];
const now = new Date('2026-12-02T12:00:00Z').getTime();
function store(scope: 'guest' | `account:${string}` = 'guest') {
 const db = new LocalDatabase(`reviews-${stores.length}`, scope); stores.push(db); return db;
}
afterEach(async () => { for (const db of stores) await db.delete(); stores.length = 0; });
async function phrase(db: LocalDatabase, paragraph = 'p') {
 return savePhrase({ ...pickWord('A river bank.', 8, paragraph)!, bookId: 'book', version: '1', chapter: 0, learningStatus: 'learning', translated: { text: 'bank', sentence: 'A river bank.', translation: 'берег', sentenceTranslation: 'Берег реки.', provider: 'mymemory-v1' } }, db);
}
it('uses a versioned capped ladder and resets a forgotten card', () => {
 let state;
 for (const days of [1,3,7,14,30,30]) {
  state = nextReview(state, 'remember', now);
  expect(state).toMatchObject({ version: reviewVersion, dueAt: now + days * 86400000 });
 }
 expect(nextReview(state, 'again', now)).toEqual({ version: reviewVersion, level: 0, dueAt: now + 600000 });
});
it('only queues translated learning words, prioritizes due cards and caps the daily introductions', async () => {
 const db = store();
 for (let i=0;i<8;i++) await phrase(db, `new-${i}`);
 const due = await phrase(db, 'due');
 await db.phrases.update(due.id, { review: { version: reviewVersion, level: 1, dueAt: now - 1 } });
 const missing = await phrase(db, 'missing'); await db.phrases.update(missing.id, { translated: undefined });
 const known = await phrase(db, 'known'); await setPhraseLearningStatus(known.id, 'known', db);
 const saved = await phrase(db, 'saved'); await setPhraseLearningStatus(saved.id, 'saved', db);
 expect((await reviewAvailability(db, now)).missingTranslation).toBe(1);
 const session = await startReview(db, now);
 expect(session.queue).toHaveLength(6); expect(session.queue[0].phraseId).toBe(due.id);
 for (let cursor = 0; cursor < session.queue.length; cursor++) {
  await actOnReview(db, session.sessionId, cursor, 'reveal', now);
  await actOnReview(db, session.sessionId, cursor, 'remember', now);
 }
 expect((await reviewAvailability(db, now + 1000)).queue).toEqual([]);
 expect((await reviewAvailability(db, now + 86400000)).queue).toHaveLength(8);
});
it('persists reveal, cursor and schedule; retries each error only once and deduplicates concurrent ratings', async () => {
 const db = store(); const row = await phrase(db);
 const session = await startReview(db, now);
 await expect(actOnReview(db, session.sessionId, 0, 'remember', now)).rejects.toThrow('перевод');
 await actOnReview(db, session.sessionId, 0, 'reveal', now);
 db.close(); await db.open();
 expect((await startReview(db, now)).revealed).toBe(true);
 await Promise.all([actOnReview(db, session.sessionId, 0, 'again', now), actOnReview(db, session.sessionId, 0, 'again', now)]);
 expect(await db.reviewAnswers.count()).toBe(1);
 expect((await db.reviewSessions.get('active'))?.queue).toHaveLength(2);
 await actOnReview(db, session.sessionId, 1, 'reveal', now);
 await actOnReview(db, session.sessionId, 1, 'again', now);
 db.close(); await db.open();
 expect((await db.reviewSessions.get('active'))?.cursor).toBe(2);
 expect((await db.reviewSessions.get('active'))?.queue).toHaveLength(2);
 expect((await db.phrases.get(row.id))?.review?.dueAt).toBe(now + 600000);
 expect(await db.reviewAnswers.count()).toBe(2);
 expect(await db.outbox.count()).toBe(0);
});
it('rolls back schedule, answer and cursor together on storage failure', async () => {
 const db = store(); const row = await phrase(db); const session = await startReview(db, now);
 await actOnReview(db, session.sessionId, 0, 'reveal', now);
 const fail = () => { throw new Error('disk failure'); };
 db.reviewSessions.hook('updating', fail);
 await expect(actOnReview(db, session.sessionId, 0, 'remember', now)).rejects.toThrow('disk failure');
 db.reviewSessions.hook('updating').unsubscribe(fail);
 expect(await db.reviewAnswers.count()).toBe(0);
 expect((await db.phrases.get(row.id))?.review).toBeUndefined();
 expect((await db.reviewSessions.get('active'))?.cursor).toBe(0);
 await actOnReview(db, session.sessionId, 0, 'remember', now);
 expect(await db.reviewAnswers.count()).toBe(1);
});
it('keeps guest and accounts isolated and skips removed or unselected words without resurrection', async () => {
 const guest = store(); const a = store('account:a'); const b = store('account:b');
 const first = await phrase(a, 'a'); const second = await phrase(a, 'b');
 const session = await startReview(a, now);
 expect((await reviewAvailability(guest, now)).queue).toHaveLength(0);
 expect((await reviewAvailability(b, now)).queue).toHaveLength(0);
 await a.phrases.delete(first.id); await setPhraseLearningStatus(second.id, 'known', a);
 await actOnReview(a, session.sessionId, 0, 'reveal', now);
 await actOnReview(a, session.sessionId, 1, 'remember', now);
 expect((await a.reviewSessions.get('active'))?.cursor).toBe(2);
 expect(await a.reviewAnswers.count()).toBe(0); expect(await a.phrases.get(first.id)).toBeUndefined();
 // A stale event from an earlier session must not affect the new session.
 await setPhraseLearningStatus(second.id, 'learning', a);
 const next = await startReview(a, now);
 await actOnReview(a, session.sessionId, 0, 'reveal', now);
 expect((await a.reviewSessions.get('active'))?.sessionId).toBe(next.sessionId);
 expect((await a.reviewSessions.get('active'))?.revealed).toBe(false);
});
it('upgrades v9 keeping phrases, statuses and positions', async () => {
 const db = store(); const old = new Dexie(db.name);
 old.version(9).stores({ phrases: 'id, bookId, [bookId+version]', positions: 'bookId' });
 const row = { id: 'legacy', bookId: 'book', learningStatus: 'learning' };
 await old.table('phrases').put(row); await old.table('positions').put({ bookId: 'book', chapter: 3 }); old.close();
 await db.open();
 expect(await db.phrases.get('legacy')).toEqual(row);
 expect(await db.positions.get('book')).toMatchObject({ chapter: 3 });
 expect(await db.reviewAnswers.count()).toBe(0); expect(await db.reviewSessions.count()).toBe(0);
});
