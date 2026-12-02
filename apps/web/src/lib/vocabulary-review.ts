import type { LocalDatabase } from './db';
import { phraseLearningStatus, type SavedPhrase } from './reader-phrases';
import { isPhraseTranslation } from './translation';
import { randomId } from './random-id';

export const reviewVersion = 'ladder-v1' as const;
const intervals = [1, 3, 7, 14, 30];
const dayMs = 86400000;
export interface PhraseReviewState { version: typeof reviewVersion; level: number; dueAt: number }
export interface ReviewSession {
 id: 'active'; sessionId: string; createdAt: number;
 queue: { phraseId: string; retry: boolean }[]; cursor: number; revealed: boolean;
}
export interface ReviewAnswer {
 id: string; sessionId: string; phraseId: string; reviewedAt: number;
 rating: 'again' | 'remember'; isNew: boolean; version: typeof reviewVersion;
 before?: PhraseReviewState; after: PhraseReviewState;
}
export function canReview(row: SavedPhrase) {
 return phraseLearningStatus(row) === 'learning' && isPhraseTranslation(row.translated) && row.translated.text === row.text;
}
export function nextReview(previous: PhraseReviewState | undefined, rating: ReviewAnswer['rating'], now: number): PhraseReviewState {
 const level = rating === 'again' ? 0 : Math.min((previous?.level ?? 0) + 1, intervals.length);
 return { version: reviewVersion, level, dueAt: now + (level === 0 ? 10 * 60000 : intervals[level - 1] * dayMs) };
}
export async function reviewAvailability(store: LocalDatabase, now = Date.now()) {
 const start = new Date(now); start.setHours(0, 0, 0, 0);
 const [rows, answers] = await Promise.all([store.phrases.toArray(), store.reviewAnswers.where('reviewedAt').between(start.getTime(), now, true, true).toArray()]);
 const introduced = new Set(answers.filter(answer => answer.isNew).map(answer => answer.phraseId)).size;
 const eligible = rows.filter(canReview);
 const due = eligible.filter(row => row.review && row.review.dueAt <= now).sort((a,b) => a.review!.dueAt - b.review!.dueAt || a.id.localeCompare(b.id));
 const fresh = eligible.filter(row => !row.review).sort((a,b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
 return { queue: [...due, ...fresh.slice(0, Math.max(0, 5 - introduced))].slice(0, 10).map(row => ({ phraseId: row.id, retry: false })), nextDueAt: eligible.filter(row => row.review && row.review.dueAt > now).reduce<number | undefined>((next, row) => Math.min(next ?? Infinity, row.review!.dueAt), undefined), missingTranslation: rows.filter(row => phraseLearningStatus(row) === 'learning' && !canReview(row)).length };
}
export async function startReview(store: LocalDatabase, now = Date.now()) {
 return store.transaction('rw', store.phrases, store.reviewSessions, store.reviewAnswers, async () => {
  const active = await store.reviewSessions.get('active');
  if (active && active.cursor < active.queue.length) return active;
  const { queue } = await reviewAvailability(store, now);
  const session: ReviewSession = { id: 'active', sessionId: randomId(), createdAt: now, queue, cursor: 0, revealed: false };
  await store.reviewSessions.put(session); return session;
 });
}
// The session ID and cursor are the durable operation key. Stale clicks or
// a lost response cannot rate the next card or append a duplicate answer.
export async function actOnReview(store: LocalDatabase, sessionId: string, cursor: number, action: 'reveal' | 'skip' | ReviewAnswer['rating'], now = Date.now()) {
 return store.transaction('rw', store.phrases, store.reviewSessions, store.reviewAnswers, async () => {
  const session = await store.reviewSessions.get('active');
  if (!session || session.sessionId !== sessionId || session.cursor !== cursor || cursor >= session.queue.length) return;
  const item = session.queue[cursor]; const row = await store.phrases.get(item.phraseId);
  if (!row || !canReview(row) || action === 'skip') {
   await store.reviewSessions.put({ ...session, cursor: cursor + 1, revealed: false }); return;
  }
  if (action === 'reveal') { await store.reviewSessions.put({ ...session, revealed: true }); return; }
  if (!session.revealed) throw new Error('Сначала открой перевод.');
  const after = nextReview(row.review, action, now);
  await store.reviewAnswers.add({ id: `${sessionId}:${cursor}`, sessionId, phraseId: row.id, reviewedAt: now, rating: action, isNew: !row.review, version: reviewVersion, before: row.review, after });
  await store.phrases.update(row.id, { review: after });
  const queue = action === 'again' && !item.retry ? [...session.queue, { phraseId: row.id, retry: true }] : session.queue;
  await store.reviewSessions.put({ ...session, queue, cursor: cursor + 1, revealed: false });
 });
}
