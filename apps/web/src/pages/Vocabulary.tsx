import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useAccount } from '../lib/auth';
import { accountDatabase } from '../lib/account-reading';
import { db, type LocalDatabase } from '../lib/db';
import { findPhrases, phraseLearningStatus, setPhraseLearningStatus, saveManualTranslation, savePhraseLemma, type PhraseLearningStatus, type SavedPhrase } from '../lib/reader-phrases';
import { staticHost } from '../lib/hosting';
import { books } from './Library';
import { VocabularyReview } from './VocabularyReview';
import styles from './Reader.module.css';

export function Vocabulary() {
 const account = useAccount();
 const user = !staticHost && !account.checking ? account.session?.user ?? account.localAccount : null;
 const [scope, setScope] = useState<'guest' | 'account'>('guest');
 const store = scope === 'account' && user ? accountDatabase(user.id) : db;
 return <><Link className="text-button" to="/profile">← Профиль</Link><h1 className="section">Мой словарь</h1><p className="description">Слова и фразы из всех книг. Сохранены только на этом устройстве.</p>{user && <div className="theme-options section" aria-label="Чей словарь"><button className="secondary" aria-pressed={scope === 'guest'} onClick={() => setScope('guest')}>Гостевой</button><button className="secondary" aria-pressed={scope === 'account'} onClick={() => setScope('account')}>Аккаунт</button></div>}<VocabularyReview key={store.name} store={store}><VocabularyList store={store} /></VocabularyReview></>;
}
function VocabularyList({ store }: { store: LocalDatabase }) {
 const data = useLiveQuery(async () => {
  try { return { rows: await store.phrases.toArray(), error: false }; }
  catch { return { rows: [], error: true }; }
 }, [store]);
 const [query, setQuery] = useState('');
 const [filter, setFilter] = useState<'all' | PhraseLearningStatus>('all');
 const [removed, setRemoved] = useState<SavedPhrase | null>(null);
 const [error, setError] = useState('');
 const [busy, setBusy] = useState(false);
 async function changeStatus(row: SavedPhrase, status: PhraseLearningStatus) {
  setBusy(true); setError('');
  try { await setPhraseLearningStatus(row.id, status, store); }
  catch { setError('Не удалось изменить статус. Возможно, запись уже удалена. Попробуй ещё раз.'); }
  finally { setBusy(false); }
 }
 async function remove(row: SavedPhrase) {
  setBusy(true); setError('');
  try { await store.phrases.delete(row.id); setRemoved(row); }
  catch { setError('Не удалось удалить запись. Попробуй ещё раз.'); }
  finally { setBusy(false); }
 }
 async function undo() {
  if (!removed) return;
  setBusy(true); setError('');
  try { await store.transaction('rw', store.phrases, async () => { if (!await store.phrases.get(removed.id)) await store.phrases.add(removed); }); setRemoved(null); }
  catch { setError('Не удалось восстановить запись. Попробуй ещё раз.'); }
  finally { setBusy(false); }
 }
 const rows = findPhrases(data?.rows ?? [], query, books, filter);
 return <div className={styles.phrases}><label className="field-label section" htmlFor="vocabulary-search">Найти слово, начальную форму или перевод</label><input id="vocabulary-search" type="search" value={query} onChange={e => setQuery(e.target.value)} /><div className={styles.vocabularyFilters} role="group" aria-label="Статус слов">{([['all', 'Все'], ['saved', 'Сохранённые'], ['learning', 'Хочу учить'], ['known', 'Знаю']] as const).map(([value, label]) => <button key={value} className="secondary" aria-pressed={filter === value} onClick={() => setFilter(value)}>{label} · {(data?.rows ?? []).filter(row => value === 'all' || phraseLearningStatus(row) === value).length}</button>)}</div>{query && <button className="text-button" onClick={() => setQuery('')}>Очистить поиск</button>}{error && <p role="alert">{error}</p>}{removed && <p role="status">Удалено: {removed.text}. <button className="text-button" disabled={busy} onClick={() => void undo()}>Отменить удаление</button></p>}{!data ? <p role="status">Загружаем словарь…</p> : data.error ? <p role="alert">Не удалось открыть словарь. Открой эту страницу ещё раз.</p> : !data.rows.length ? <p className="description section">Пока нет сохранённых слов и фраз. Нажми слово или выдели фразу при чтении английской книги.</p> : <><p className="description section" role="status">Найдено: {rows.length} из {data.rows.length}</p>{!rows.length && <p className="description">Попробуй другой статус, слово, перевод или название книги.</p>}<ul className={styles.bookmarkList}>{rows.map(row => {
 const book = books.find(book => book.id === row.bookId);
 const available = book?.version === row.version;
 return <li key={row.id} className={styles.bookmarkCard}><div className={styles.bookmarkOpen}><b lang="en">{row.text}</b>{row.translated && <><span>{row.translated.translation}</span><small>{row.translated.provider === 'manual-v1' ? 'Твой перевод' : 'Машинный перевод · MyMemory'}</small></>}<p className={styles.bookmarkExcerpt} lang="en">{row.context}</p><small>{book?.title ?? 'Книга вне каталога'} · Глава {row.chapter + 1}</small>{available ? <Link className="text-button" to={store.scope === 'guest' ? '/read/$bookId' : '/account/read/$bookId'} params={{ bookId: row.bookId }} search={{ phrase: row.id }}>Вернуться к месту</Link> : <small>Это издание сейчас недоступно. Запись сохранена.</small>}<PhraseLemma row={row} store={store} /><ManualTranslation key={row.id} row={row} store={store} /><label className={styles.vocabularyStatus}>Статус «{row.text}»<select value={phraseLearningStatus(row)} disabled={busy} onChange={event => void changeStatus(row, event.target.value as PhraseLearningStatus)}><option value="saved">Сохранено</option><option value="learning">Хочу учить</option><option value="known">Знаю</option></select></label><button className="text-button" disabled={busy} onClick={() => void remove(row)}>Удалить «{row.text}»</button></div></li>;
 })}</ul></>}</div>;
}

function ManualTranslation({ row, store }: { row: SavedPhrase; store: LocalDatabase }) {
 const [editing, setEditing] = useState(false);
 const [text, setText] = useState('');
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [done, setDone] = useState(false);
 return <div>{editing ? <form onSubmit={async event => {
  event.preventDefault(); if (busy) return;
  setBusy(true); setError('');
  try { await saveManualTranslation(row.id, text, store); setEditing(false); setDone(true); }
  catch (error) { setError(error instanceof Error ? error.message : 'Не удалось сохранить перевод. Попробуй ещё раз.'); }
  finally { setBusy(false); }
 }}><label className={styles.vocabularyStatus}>Твой перевод «{row.text}»<textarea value={text} maxLength={4000} rows={3} required onChange={event => setText(event.target.value)} /></label><p className="description">Укажи значение в этом отрывке. Перевод сохранится на устройстве; для повторения выбери «Хочу учить».</p><button className="secondary" disabled={busy || !text.trim()} type="submit">{busy ? 'Сохраняем…' : 'Сохранить перевод'}</button> <button className="text-button" type="button" disabled={busy} onClick={() => { setEditing(false); setError(''); }}>Отмена</button>{error && <p role="alert">{error}</p>}</form> : <button className="text-button" onClick={() => { setText(row.translated?.translation ?? ''); setEditing(true); setDone(false); }}>{row.translated ? 'Изменить перевод' : 'Добавить свой перевод'}</button>}{done && <p role="status">Твой перевод сохранён.</p>}</div>;
}

function PhraseLemma({ row, store }: { row: SavedPhrase; store: LocalDatabase }) {
 const [editing, setEditing] = useState(false);
 const [text, setText] = useState('');
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [done, setDone] = useState(false);
 return <div>{row.lemma && <p className="description">Начальная форма: <span lang="en">{row.lemma}</span></p>}{editing ? <form onSubmit={async event => {
  event.preventDefault(); if (busy) return;
  setBusy(true); setError('');
  try { await savePhraseLemma(row.id, text, store); setEditing(false); setDone(true); }
  catch (error) { setError(error instanceof Error ? error.message : 'Не удалось сохранить начальную форму. Попробуй ещё раз.'); }
  finally { setBusy(false); }
 }}><label className={styles.vocabularyStatus}>Начальная форма «{row.text}»<input lang="en" value={text} maxLength={160} autoCapitalize="none" spellCheck={false} onChange={event => setText(event.target.value)} /></label><p className="description">Например, gave up → give up. Форма из книги и контекст сохранятся. Пустое поле уберёт начальную форму.</p><button className="secondary" disabled={busy} type="submit">{busy ? 'Сохраняем…' : 'Сохранить форму'}</button> <button className="text-button" type="button" disabled={busy} onClick={() => { setEditing(false); setError(''); }}>Отмена</button>{error && <p role="alert">{error}</p>}</form> : <button className="text-button" onClick={() => { setText(row.lemma ?? ''); setEditing(true); setDone(false); }}>{row.lemma ? 'Изменить начальную форму' : 'Указать начальную форму'}</button>}{done && <p role="status">Начальная форма сохранена.</p>}</div>;
}
