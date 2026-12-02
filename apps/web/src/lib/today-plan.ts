import type { LocalDatabase } from './db';
import type { Book } from './books';
import { canReview, reviewAvailability } from './vocabulary-review';
import { goalDay, goalMinutes } from './daily-goal';
import { sumReadingSeconds } from './reading';

export async function latestReadingPosition(store: LocalDatabase, books: Book[]) {
 return (await store.positions.toArray()).filter(position => books.some(book => book.id === position.bookId && book.version === position.version))
  .sort((a,b) => b.updatedAt.localeCompare(a.updatedAt) || a.bookId.localeCompare(b.bookId))[0];
}
export async function loadTodayPlan(store: LocalDatabase, now = new Date()) {
 return store.transaction('r', store.dailyGoals, store.sessions, store.phrases, store.reviewAnswers, store.reviewSessions, async () => {
  const goal = await store.dailyGoals.get('local');
  const day = goalDay(goal?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone, now);
  const minutes = goalMinutes(goal ?? {changes:[]}, day);
  const seconds = sumReadingSeconds(await store.sessions.where('day').equals(day).toArray());
  const available = await reviewAvailability(store, now.getTime());
  const session = await store.reviewSessions.get('active');
  const active = session && session.cursor < session.queue.length;
  const pending = active ? session.queue.slice(session.cursor) : [];
  const rows = active ? await store.phrases.bulkGet(pending.map(item=>item.phraseId)) : [];
  const remaining = active ? rows.filter(row => row && canReview(row)).length : available.queue.length;
  const midnight = new Date(now); midnight.setHours(0,0,0,0);
  const answers = await store.reviewAnswers.where('reviewedAt').between(midnight.getTime(), now.getTime(), true, true).toArray();
  return { scope:store.scope, day, minutes, seconds, readingComplete:seconds >= minutes*60,
   remainingSeconds:Math.max(0,minutes*60-seconds), remaining, active:!!active,
   answers:answers.length, words:new Set(answers.map(answer=>answer.phraseId)).size,
   nextDueAt:available.nextDueAt, missingTranslation:available.missingTranslation };
 });
}
