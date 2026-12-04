import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { LocalDatabase } from '../lib/db';
import { actOnReview, canReview, nextReview, reviewAvailability, startReview, type ReviewAnswer } from '../lib/vocabulary-review';
import { books } from './Library';
import styles from './Reader.module.css';

export function VocabularyReview({ store, children }: { store: LocalDatabase; children: ReactNode }) {
 const heading = useRef<HTMLHeadingElement>(null);
 const [open, setOpen] = useState(false);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [clock, setClock] = useState(Date.now);
 useEffect(() => {
  const timer = window.setInterval(() => setClock(Date.now()), 30000);
  return () => window.clearInterval(timer);
 }, []);
 const data = useLiveQuery(async () => {
  try {
   const session = await store.reviewSessions.get('active');
   const item = session?.queue[session.cursor];
   return { session, row: item ? await store.phrases.get(item.phraseId) : undefined, available: await reviewAvailability(store, Date.now()), error: false };
  } catch { return { error: true } as const; }
 }, [store, clock]);
 async function start() {
  setBusy(true); setError('');
  try { await startReview(store); setOpen(true); }
  catch { setError('Не удалось открыть повторение. Попробуй ещё раз.'); }
  finally { setBusy(false); }
 }
 async function act(action: 'reveal' | 'skip' | ReviewAnswer['rating']) {
  if (!data?.session) return;
  setBusy(true); setError('');
  try { await actOnReview(store, data.session.sessionId, data.session.cursor, action); }
  catch { setError('Ответ не сохранён. Попробуй ещё раз.'); }
  finally { setBusy(false); }
 }
 useEffect(() => { if (open) heading.current?.focus(); }, [open, data?.session?.cursor]);
 if (!data) return <><p role="status">Загружаем повторение…</p>{children}</>;
 if (data.error) return <><p role="alert">Не удалось загрузить повторение. Открой словарь ещё раз.</p>{children}</>;
 const { session, row, available } = data;
 const active = session && session.cursor < session.queue.length;
 const book = books.find(book => book.id === row?.bookId);
 const now = Date.now();
 const days = row ? Math.round((nextReview(row.review, 'remember', now).dueAt - now) / 86400000) : 1;
 return <><section className={styles.review} aria-label="Повторение слов"><h2 ref={heading} tabIndex={-1}>Повторение</h2>{error && <p role="alert">{error}</p>}{!open ? <>
  <p>Повторяй слова с отметкой «Хочу учить». До 10 карточек за сессию и до 5 новых в день.</p>
  {available.missingTranslation > 0 && <p>Без перевода: {available.missingTranslation}. Добавь свой перевод в словаре или получи перевод в читалке.</p>}
  {active || available.queue.length ? <button className="primary" disabled={busy} onClick={() => void start()}>{active ? 'Продолжить повторение' : `Повторить слова · ${available.queue.length}`}</button> : <p>На сейчас всё. Новые слова отметь «Хочу учить», остальные появятся по расписанию.{available.nextDueAt && <> Ближайшее повторение: {new Date(available.nextDueAt).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}.</>}</p>}
 </> : !active ? <><p role="status">Сессия завершена. Ответы сохранены.</p><button className="secondary" onClick={() => setOpen(false)}>К словарю</button></> : <>
  <p role="status">Карточка {session.cursor + 1} из {session.queue.length}</p>
  {!row || !canReview(row) ? <><p>Это слово больше не доступно для повторения.</p><button className="primary" disabled={busy} onClick={() => void act('skip')}>Следующая карточка</button></> : <article key={`${session.sessionId}:${session.cursor}`} className={styles.reviewCard}>
   <h3 lang="en">{row.text}</h3><p lang="en">{row.context}</p><small>{book?.title ?? 'Книга вне каталога'} · Глава {row.chapter + 1}</small>
   {!session.revealed ? <><p>Вспомни значение слова в этом отрывке.</p><button className="primary" disabled={busy} onClick={() => void act('reveal')}>Показать перевод</button></> : <>
    <div className={styles.reviewAnswer}><h4>Перевод</h4><p>{row.translated!.translation}</p>{row.translated!.sentenceTranslation && <p>{row.translated!.sentenceTranslation}</p>}{row.translated!.provider === 'manual-v1' && <small>Твой перевод</small>}</div>
    <p>Помню — повтор через {days} дн. Не помню — {session.queue[session.cursor].retry ? 'повтор через 10 минут.' : 'ещё раз в конце сессии; при повторной ошибке — через 10 минут.'}</p>
    <div className={styles.vocabularyFilters}><button className="secondary" disabled={busy} onClick={() => void act('again')}>Не помню</button><button className="primary" disabled={busy} onClick={() => void act('remember')}>Помню</button></div>
   </>}
  </article>}
  <button className="text-button" disabled={busy} onClick={() => setOpen(false)}>Продолжить позже</button>
 </>}</section>{!open && children}</>;
}
