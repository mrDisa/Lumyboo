import { useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { BookContent } from '../lib/books';
import type { LocalDatabase } from '../lib/db';
import { phraseId, pickPhrase, savePhrase, type SavedPhrase, type TextPick } from '../lib/reader-phrases';
import styles from '../pages/Reader.module.css';

export function ReaderPhraseCard({ pick, store, bookId, version, chapter }: { pick: TextPick; store: LocalDatabase; bookId: string; version: string; chapter: number }) {
 const value = { ...pick, bookId, version, chapter };
 const saved = useLiveQuery(async () => await store.phrases.get(phraseId(value)) ?? null, [store, bookId, version, chapter, pick]);
 const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [done, setDone] = useState('');
 async function toggle() {
  if (busy || saved === undefined) return;
  setBusy(true); setError(''); setDone('');
  try {
   if (saved) { await store.phrases.delete(saved.id); setDone('Сохранение отменено.'); }
   else { await savePhrase(value, store); setDone('Сохранено на устройстве.'); }
  } catch { setError('Не удалось сохранить изменение. Попробуй ещё раз.'); }
  finally { setBusy(false); }
 }
 return <div className={styles.phrases}><h3 className={styles.phraseWord} lang="en">{pick.text}</h3><p className="description">Сохрани слово или выражение вместе с контекстом, чтобы вернуться к нему позже.</p><blockquote className={styles.phraseContext} lang="en">{pick.context.slice(0, pick.start)}<mark>{pick.text}</mark>{pick.context.slice(pick.end)}</blockquote><button className={saved ? 'secondary' : 'primary'} disabled={busy || saved === undefined} onClick={() => void toggle()}>{busy ? 'Сохраняем…' : saved ? 'Отменить сохранение' : 'Сохранить в слова и фразы'}</button><p className={styles.timeCaption}>Список хранится только на этом устройстве.</p><p role="status">{done}</p>{error && <p role="alert">{error}</p>}</div>;
}

export function ReaderPhrases({ store, content, chapter, choose, open }: { store: LocalDatabase; content: BookContent; chapter: number; choose: (pick: TextPick) => void; open: (phrase: SavedPhrase) => void }) {
 const rows = useLiveQuery(() => store.phrases.where('bookId').equals(content.id).toArray(), [store, content.id]);
 const [paragraphId, setParagraphId] = useState(content.chapters[chapter].paragraphs[0].id);
 const [text, setText] = useState(''); const [error, setError] = useState(''); const [removed, setRemoved] = useState<SavedPhrase | null>(null);
 const paragraphs = content.chapters[chapter].paragraphs;
 function add(event: FormEvent) {
  event.preventDefault(); setError('');
  const paragraph = paragraphs.find(p => p.id === paragraphId)!;
  const start = paragraph.text.toLowerCase().indexOf(text.trim().toLowerCase());
  const pick = start < 0 ? null : pickPhrase(paragraph.text, start, start + text.trim().length, paragraph.id);
  if (!pick) { setError('Введи слово или короткую фразу из выбранного абзаца (до 160 символов).'); return; }
  choose(pick);
 }
 async function remove(row: SavedPhrase) {
  try { await store.phrases.delete(row.id); setRemoved(row); setError(''); }
  catch { setError('Не удалось удалить запись. Попробуй ещё раз.'); }
 }
 async function undo() {
  if (!removed) return;
  try { await store.transaction('rw', store.phrases, async () => { if (!await store.phrases.get(removed.id)) await store.phrases.add(removed); }); setRemoved(null); setError(''); }
  catch { setError('Не удалось восстановить запись. Попробуй ещё раз.'); }
 }
 return <div className={styles.phrases}><p className="description">Из этой книги · только на этом устройстве. Нажми слово в тексте или выдели фразу в одном абзаце.</p><details><summary>Добавить с клавиатуры</summary><form onSubmit={add}><label htmlFor="phrase-paragraph">Абзац текущей главы</label><select id="phrase-paragraph" value={paragraphId} onChange={e => setParagraphId(e.target.value)}>{paragraphs.map((p, index) => <option key={p.id} value={p.id}>{index + 1}. {p.text.slice(0, 70)}</option>)}</select><p className={styles.phraseContext} lang="en">{paragraphs.find(p => p.id === paragraphId)?.text}</p><label htmlFor="phrase-text">Слово или фраза из абзаца</label><input id="phrase-text" value={text} maxLength={160} onChange={e => setText(e.target.value)} /><button className="secondary section" type="submit">Открыть фразу</button></form></details>{error && <p role="alert">{error}</p>}{removed && <p role="status">Удалено: {removed.text}. <button className="text-button" onClick={() => void undo()}>Отменить удаление</button></p>}{!rows ? <p role="status">Загружаем…</p> : !rows.length ? <p className="description">Пока нет сохранённых слов и фраз.</p> : <ul className={styles.bookmarkList}>{[...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(row => <li key={row.id} className={styles.bookmarkCard}><div className={styles.bookmarkOpen}><b lang="en">{row.text}</b><p className={styles.bookmarkExcerpt} lang="en">{row.context}</p><small>Глава {row.chapter + 1}{row.version !== content.version && ' · прежнее издание'}</small><button className="text-button" disabled={row.version !== content.version || !content.chapters[row.chapter]?.paragraphs.some(p => p.id === row.paragraph && p.text === row.context)} onClick={() => open(row)}>Вернуться к месту</button><button className="text-button" onClick={() => void remove(row)}>Удалить «{row.text}»</button></div></li>)}</ul>}</div>;
}
