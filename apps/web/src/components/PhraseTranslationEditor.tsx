import { useState } from 'react';
import type { LocalDatabase } from '../lib/db';
import { saveManualTranslation, type SavedPhrase } from '../lib/reader-phrases';
import styles from '../pages/Reader.module.css';

export function PhraseTranslationEditor({ row, store }: { row: SavedPhrase; store: LocalDatabase }) {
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

