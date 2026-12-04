import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { BookContent } from '../lib/books';
import type { LocalDatabase } from '../lib/db';
import { PhraseTranslationEditor } from './PhraseTranslationEditor';
import { phraseLearningStatus, setPhraseLearningStatus, type PhraseLearningStatus, phraseId, pickPhrase, savePhrase, savePhraseTranslation, type SavedPhrase, type TextPick } from '../lib/reader-phrases';
import { translationAvailable, translationColdStart } from '../lib/api';
import { translatePhrase, translationSentence, type PhraseTranslation } from '../lib/translation';
import styles from '../pages/Reader.module.css';

export function ReaderPhraseCard({ pick, store, bookId, version, chapter }: { pick: TextPick; store: LocalDatabase; bookId: string; version: string; chapter: number }) {
 const value = { ...pick, bookId, version, chapter };
 const saved = useLiveQuery(async () => await store.phrases.get(phraseId(value)) ?? null, [store, bookId, version, chapter, pick]);
 const request = useRef<AbortController | null>(null);
 useEffect(() => () => request.current?.abort(), []);
 const [lastTranslation, setLastTranslation] = useState<PhraseTranslation | null>(null);
 const translated = saved?.translated ?? lastTranslation;
 const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [done, setDone] = useState('');
 async function toggle() {
  if (busy || saved === undefined) return;
  setBusy(true); setError(''); setDone('');
  try {
   if (saved) { await store.phrases.delete(saved.id); setDone('Сохранение отменено.'); }
   else { if (translated) await savePhraseTranslation(value, translated, store); else await savePhrase(value, store); setDone('Сохранено на устройстве.'); }
  } catch { setError('Не удалось сохранить изменение. Попробуй ещё раз.'); }
  finally { setBusy(false); }
 }
 async function changeStatus(status: PhraseLearningStatus) {
  if (!saved || busy) return;
  setBusy(true); setError('');
  try { await setPhraseLearningStatus(saved.id, status, store); setDone(status === 'learning' ? 'Слово добавлено в повторение.' : 'Статус сохранён.'); }
  catch { setError('Не удалось изменить статус. Попробуй ещё раз.'); }
  finally { setBusy(false); }
 }
 async function translate() {
  if (busy) return;
  const controller = new AbortController(); request.current = controller;
  setBusy(true); setError(''); setDone('');
  try {
   const result = await translatePhrase(pick, controller.signal);
   controller.signal.throwIfAborted(); setLastTranslation(result);
   await savePhraseTranslation(value, result, store, controller.signal);
   if (!controller.signal.aborted) setDone('Перевод сохранён на устройстве.');
  } catch (error) {
   if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Не удалось получить или сохранить перевод. Попробуй ещё раз.');
  } finally { if (!controller.signal.aborted) setBusy(false); }
 }
 return <div className={styles.phrases}><h3 className={styles.phraseWord} lang="en">{pick.text}</h3><p className="description">Сохрани слово или выражение вместе с контекстом, чтобы вернуться к нему позже.</p>{translated && <section className={styles.translation} aria-label="Перевод"><h4>Перевод слова или фразы</h4><p>{translated.translation}</p>{translated.sentenceTranslation && <><h4>Предложение в переводе</h4><p>{translated.sentenceTranslation}</p></>}<small>{translated.provider === 'manual-v1' ? 'Твой перевод' : 'Машинный перевод · MyMemory. Значение слова уточняй по предложению.'}</small></section>}{!translated && translationAvailable && <div><p className={styles.timeCaption}>Для перевода отправим слово и одно предложение в MyMemory. <a href="https://mymemory.translated.net/terms-and-conditions" target="_blank" rel="noreferrer">Условия сервиса ↗</a></p>{translationSentence(pick) ? <button className="primary section" disabled={busy || saved === undefined} onClick={() => void translate()}>{busy ? 'Переводим…' : 'Перевести и сохранить'}</button> : <p className="description">Выбери фразу в одном коротком предложении для перевода. Сейчас её можно сохранить без перевода.</p>}{busy && translationColdStart && <p className={styles.timeCaption} role="status">Первый запуск перевода может занять до минуты.</p>}</div>}<blockquote className={styles.phraseContext} lang="en">{pick.context.slice(0, pick.start)}<mark>{pick.text}</mark>{pick.context.slice(pick.end)}</blockquote><button className={saved ? 'secondary' : 'primary'} disabled={busy || saved === undefined} onClick={() => void toggle()}>{busy ? 'Сохраняем…' : saved ? 'Отменить сохранение' : 'Сохранить в слова и фразы'}</button>{saved && <><PhraseTranslationEditor key={saved.id} row={saved} store={store} />{saved.translated && <label className={styles.vocabularyStatus}>Что делать со словом?<select disabled={busy} value={phraseLearningStatus(saved)} onChange={event=>void changeStatus(event.target.value as PhraseLearningStatus)}><option value="saved">Оставить в словаре</option><option value="learning">Хочу учить · добавить в повторение</option><option value="known">Знаю</option></select></label>}<p className={styles.timeCaption}>{saved.translated ? 'Карточки выбранных слов доступны в «Мой словарь» на главной. Закрой окно, чтобы продолжить чтение.' : 'Добавь свой перевод здесь. Затем можно выбрать слово для повторения.'}</p></>}{!translated && !translationAvailable && <p className={styles.timeCaption}>Автоматический перевод сейчас недоступен. Сохрани слово — и сможешь добавить свой перевод, не выходя из книги.</p>}<p className={styles.timeCaption}>Словарь хранится только на этом устройстве.</p><p role="status">{done}</p>{error && <p role="alert">{error}</p>}</div>;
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
 return <div className={styles.phrases}><p className="description">Из этой книги · только на этом устройстве. Нажми слово в тексте или выдели фразу в одном абзаце.</p><details><summary>Добавить с клавиатуры</summary><form onSubmit={add}><label htmlFor="phrase-paragraph">Абзац текущей главы</label><select id="phrase-paragraph" value={paragraphId} onChange={e => setParagraphId(e.target.value)}>{paragraphs.map((p, index) => <option key={p.id} value={p.id}>{index + 1}. {p.text.slice(0, 70)}</option>)}</select><p className={styles.phraseContext} lang="en">{paragraphs.find(p => p.id === paragraphId)?.text}</p><label htmlFor="phrase-text">Слово или фраза из абзаца</label><input id="phrase-text" value={text} maxLength={160} onChange={e => setText(e.target.value)} /><button className="secondary section" type="submit">Открыть фразу</button></form></details>{error && <p role="alert">{error}</p>}{removed && <p role="status">Удалено: {removed.text}. <button className="text-button" onClick={() => void undo()}>Отменить удаление</button></p>}{!rows ? <p role="status">Загружаем…</p> : !rows.length ? <p className="description">Пока нет сохранённых слов и фраз.</p> : <ul className={styles.bookmarkList}>{[...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(row => <li key={row.id} className={styles.bookmarkCard}><div className={styles.bookmarkOpen}><b lang="en">{row.text}</b>{row.translated && <span>{row.translated.translation}</span>}<p className={styles.bookmarkExcerpt} lang="en">{row.context}</p><small>Глава {row.chapter + 1}{row.version !== content.version && ' · прежнее издание'}</small><button className="text-button" disabled={row.version !== content.version || !content.chapters[row.chapter]?.paragraphs.some(p => p.id === row.paragraph && p.text === row.context)} onClick={() => open(row)}>Вернуться к месту</button><button className="text-button" onClick={() => void remove(row)}>Удалить «{row.text}»</button></div></li>)}</ul>}</div>;
}
