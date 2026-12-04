import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import type { LocalDatabase } from '../lib/db';
import { loadTodayPlan } from '../lib/today-plan';
import { readingDuration } from '../lib/reading-session-history';
import styles from './TodayPlan.module.css';

export function TodayPlan({store, bookId, continuing, compact = false}: {store:LocalDatabase; bookId:string; continuing:boolean; compact?:boolean}) {
 const [clock,setClock] = useState(Date.now);
 const [attempt,setAttempt] = useState(0);
 useEffect(()=>{
  const refresh = ()=>setClock(Date.now()); const timer = window.setInterval(refresh,30000);
  window.addEventListener('focus',refresh);
  return ()=>{window.clearInterval(timer);window.removeEventListener('focus',refresh);};
 },[]);
 const snapshot = useLiveQuery(async()=>{
  try {return {data:await loadTodayPlan(store),error:false};} catch {return {data:undefined,error:true};}
 },[store,clock,attempt]);
 if (!snapshot) return <p role="status">Собираем план на сегодня…</p>;
 if (snapshot.error || !snapshot.data) return <p role="alert">Не удалось загрузить план. <button className="text-button" onClick={()=>setAttempt(value=>value+1)}>Повторить</button></p>;
 const data = snapshot.data;
 if(data.scope !== store.scope) return <p role="status">Собираем план на сегодня…</p>;
 if (compact) return <section className={`${styles.plan} ${styles.compact}`} aria-label="План на сегодня"><div className={styles.topline}><h2>Сегодня</h2><span>{data.readingComplete ? 'Цель выполнена' : `${Math.floor(data.seconds/60)} из ${data.minutes} мин`}</span></div><progress max={data.minutes*60} value={Math.min(data.seconds,data.minutes*60)} aria-label="Минуты чтения сегодня"/><p className={styles.note}>{data.readingComplete ? 'Можно продолжить читать в удовольствие.' : `До цели — ${readingDuration(data.remainingSeconds*1000)}.`}</p>{(data.active || data.remaining > 0) && <Link className={styles.reviewLink} to="/vocabulary"><span>{data.active ? 'Продолжить повторение' : 'Повторить слова'}<small>{data.active ? 'Сессия сохранена' : `Карточек на сейчас: ${data.remaining}`}</small></span><span aria-hidden="true">→</span></Link>}</section>;
 const readLink = <Link className={data.readingComplete && (data.active || data.remaining) ? 'secondary' : 'primary'} to={store.scope === 'guest' ? '/read/$bookId' : '/account/read/$bookId'} params={{bookId}}>{continuing ? 'Продолжить книгу' : 'Начать чтение'}</Link>;
 return <section className={styles.plan} aria-label="План на сегодня"><span className="eyebrow muted">Твой следующий шаг</span><h2>{!data.readingComplete ? 'Немного времени за книгой' : data.active || data.remaining ? 'Время повторить слова' : 'Сегодня можно выдохнуть'}</h2>
  <p>{!data.readingComplete ? `До цели чтения — ${readingDuration(data.remainingSeconds*1000)}.` : 'Цель чтения на этом устройстве выполнена.'}</p>
  <div className={styles.activity}><div><strong>Чтение</strong><span>{data.seconds > 0 ? readingDuration(data.seconds*1000) : '0 мин'} из {data.minutes} мин</span></div><div><strong>Повторение</strong><span>Ответов сегодня: {data.answers} · разных слов: {data.words}</span></div></div>
  <p className={styles.note}>{store.scope === 'guest' ? 'Гостевая активность на устройстве.' : 'Активность этого аккаунта на устройстве.'} Повторение считается отдельно от минут чтения.</p>
  {readLink}
  {data.active || data.remaining ? <><p>{data.active ? 'Есть незавершённая сессия.' : `Доступно карточек: ${data.remaining}.`}</p><Link className={data.readingComplete ? 'primary' : 'secondary'} to="/vocabulary">{data.active ? 'Продолжить повторение' : 'Повторить слова'}</Link></> : <><p>Сейчас нет назначенных карточек.{data.nextDueAt && <> Ближайшее повторение: {new Date(data.nextDueAt).toLocaleString('ru-RU',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'})}.</>}</p><Link className="text-button" to="/vocabulary">Мой словарь</Link></>}
  {data.missingTranslation > 0 && <p className={styles.note}>Слов без перевода: {data.missingTranslation}. Для карточек сначала нужен сохранённый перевод.</p>}
 </section>;
}
