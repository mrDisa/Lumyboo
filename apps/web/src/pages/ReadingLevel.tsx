import { useRef, useState, useEffect } from 'react';
import { Link } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useReadingOwner } from '../lib/use-reading-profile';
import type { LocalDatabase } from '../lib/db';
import { questions, levels, bookLevelLabel, levelDescriptions, assessReading, legacyQuestions, profileLabel, profileLevel, placementVersion, recommendReading, saveReadingDraft, saveReadingProfile, type ReadingDraft, type ReadingProfile } from '../lib/reading-placement';
import { BookCard } from '../components/BookCard';
import { books } from './Library';
import styles from './ReadingLevel.module.css';

export function ReadingLevel() {
 const { store, checking, unavailable } = useReadingOwner();
 if (checking) return <p role="status">Проверяем вход…</p>;
 if (unavailable) return <><p role="alert">Не удалось проверить вход.</p><Link to="/profile">Открыть профиль</Link></>;
 return <ReadingPlacement key={store.name} store={store} />;
}
function ReadingPlacement({ store }: { store: LocalDatabase }) {
 const data = useLiveQuery(async () => {
  try { return { profile: await store.readingProfiles.get('reading'), draft: await store.readingDrafts.get('active'), error: false }; }
  catch { return { profile: undefined, draft: undefined, error: true }; }
 }, [store]);
 const [draft, setDraft] = useState<ReadingDraft | null>(null);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const heading = useRef<HTMLHeadingElement>(null);
 useEffect(() => { if (draft) heading.current?.focus(); }, [draft?.step]);
 async function persist(next: ReadingDraft) {
  if (busy) return;
  setBusy(true); setError('');
  try { await saveReadingDraft(next, store); setDraft(next); }
  catch { setError('Не удалось сохранить шаг. Проверь хранилище и попробуй ещё раз.'); }
  finally { setBusy(false); }
 }
 function begin() {
  void persist({ id:'active', version:placementVersion, step:-1, answers:questions.map(()=>null), selfLevel:'unknown', genre:data?.profile?.genre ?? '', format:data?.profile?.format ?? 'any', length:data?.profile?.length ?? 'any' });
 }
 async function finish() {
  if (!draft || busy) return;
  setBusy(true); setError('');
  try { await saveReadingProfile(draft.answers as number[], draft.genre, draft.format, store, draft.length, draft.selfLevel); setDraft(null); heading.current?.focus(); }
  catch { setError('Не удалось сохранить результат. Ответы сохранены — попробуй ещё раз.'); }
  finally { setBusy(false); }
 }
 if (!data) return <p role="status">Открываем оценку…</p>;
 if (data.error) return <p role="alert">Не удалось открыть данные. Обнови страницу и попробуй ещё раз.</p>;
 const profile = data.profile;
 const step = draft?.step ?? -1;
 const question = step >= 0 ? questions[step] : undefined;
 return <div className={styles.page}><Link to="/catalog" className="text-button">← Каталог</Link><h1 ref={heading} tabIndex={-1}>{draft ? step === -1 ? 'Как ты читаешь сейчас?' : question ? 'Проверяем английский' : 'Выберем историю' : 'Твой уровень чтения'}</h1>
 <p className="description">{draft ? 'Отвечай без переводчика и подсказок. «Не знаю» точнее случайного ответа. Шаги сохраняются на устройстве.' : 'Лексика, грамматика и понимание текста — для подбора посильной книги.'}</p>
 <p className="reader-note">{store.scope === 'guest' ? 'Гостевой результат' : 'Результат аккаунта'} · только на этом устройстве</p>
 {error && <p role="alert">{error}</p>}
 {draft ? <>
  {step === -1 ? <section className={styles.question}><h2>Что ближе к твоему опыту?</h2><p>Самооценка поможет заметить расхождение с заданиями. Она не повышает результат теста.</p><label htmlFor="self-level">Чтение на английском</label><select id="self-level" disabled={busy} value={draft.selfLevel} onChange={event => void persist({...draft,selfLevel:event.target.value as ReadingDraft['selfLevel']})}><option value="unknown">Пока не знаю</option>{levels.map(level=><option key={level} value={level}>{level === 'pre-A1' ? 'До A1' : level} · {levelDescriptions[level]}</option>)}</select><p>30 заданий от простого к сложному, примерно 10–15 минут. Верхняя граница этой оценки — C1; C2 здесь не определяется.</p><p className="description">Можно остановиться и вернуться позже. Чтение книг доступно без теста.</p><button className="primary section" disabled={busy} onClick={()=>void persist({...draft,step:0})}>Начать задания</button></section> : question ? <section className={styles.question} aria-label={`Задание ${step+1}`}><p className={styles.progress}>Задание {step+1} из {questions.length} · {question.skill}</p><progress max={questions.length} value={step} aria-label="Прогресс оценки" /><p lang="en" className={styles.passage}>{question.text}</p><h2>{question.prompt}</h2><div className={styles.choices} role="group" aria-label="Варианты ответа">{[...question.options,'Не знаю'].map((option,i)=>{
   const value = i === question.options.length ? -1 : i;
   return <button key={i} className="secondary" disabled={busy} aria-pressed={draft.answers[step] === value} onClick={()=>void persist({...draft, answers:draft.answers.map((answer,index)=>index===step?value:answer)})}>{option}</button>;
  })}</div><div className={styles.actions}><button className="secondary" disabled={busy} onClick={()=>void persist({...draft,step:step-1})}>Назад</button><button className="primary" disabled={busy || draft.answers[step] === null} onClick={()=>void persist({...draft,step:step+1})}>Далее</button></div></section> : <section className={styles.question}><p>Сложность важнее предпочтений. Жанр и длина помогут выбрать среди подходящих вариантов.</p>
   <label htmlFor="reading-genre">Жанр</label><select id="reading-genre" disabled={busy} value={draft.genre} onChange={event=>void persist({...draft,genre:event.target.value})}><option value="">Любой жанр</option>{[...new Set(books.filter(book=>book.language==='en').map(book=>book.genre))].map(genre=><option key={genre}>{genre}</option>)}</select>
   <label htmlFor="reading-format">Формат</label><select id="reading-format" disabled={busy} value={draft.format} onChange={event=>void persist({...draft,format:event.target.value as ReadingProfile['format']})}><option value="any">Любой</option><option value="stories">Отдельные рассказы</option><option value="continuous">Цельная книга</option></select>
   <label htmlFor="reading-length">Объём</label><select id="reading-length" disabled={busy} value={draft.length} onChange={event=>void persist({...draft,length:event.target.value as ReadingDraft['length']})}><option value="any">Любой</option><option value="shorter">До 60 000 слов</option><option value="longer">Больше 60 000 слов</option></select>
   <div className={styles.actions}><button className="secondary" disabled={busy} onClick={()=>void persist({...draft,step:step-1})}>Назад</button><button className="primary" disabled={busy} onClick={()=>void finish()}>{busy?'Сохраняем…':'Мой результат'}</button></div></section>}
  <button className="text-button" disabled={busy} onClick={()=>setDraft(null)}>Продолжить позже</button>
 </> : <>
  {data.draft?.version === placementVersion && <section className={styles.result}><h2>Оценка не закончена</h2><p>Ответов сохранено: {data.draft.answers.filter(answer=>answer!==null).length} из {questions.length}.</p><button className="primary" onClick={()=>setDraft(data.draft!)}>Продолжить оценку</button></section>}
  {profile ? <ReadingResult profile={profile} begin={begin} busy={busy} /> : <section className={styles.result}><h2>Начнём с твоего английского</h2><p>Самооценка, 30 заданий и интересы. После прохождения уровень появится в профиле, а книги — в персональном подборе.</p><p>Оценка предварительная: задания пока не откалиброваны на группе учащихся. Она проверяет чтение, лексику и грамматику, без речи, письма и аудирования.</p><button className="primary section" disabled={busy} onClick={begin}>{data.draft ? 'Начать оценку заново' : 'Определить уровень чтения'}</button><Link className="text-button section" to="/catalog">Пока выбрать книгу самому</Link></section>}
 </>}
 </div>;
}
function ReadingResult({profile,begin,busy}:{profile:ReadingProfile;begin:()=>void;busy:boolean}) {
 const current = profileLevel(profile);
 const assessment = current ? assessReading(profile.answers) : undefined;
 const items = profile.version === placementVersion ? questions : legacyQuestions;
 const recommendations = recommendReading(books,profile);
 const mismatch = current && profile.selfLevel && profile.selfLevel !== 'unknown' && Math.abs(levels.indexOf(current)-levels.indexOf(profile.selfLevel))>=2;
 return <><section className={styles.result} aria-label="Результат оценки"><span className="eyebrow muted">Твой английский · чтение</span><h2>{profileLabel(profile)}</h2><p>Верных ответов: {profile.score} из {items.length} · {new Date(profile.completedAt).toLocaleDateString('ru-RU')}</p>
 {current ? <><p>{profile.uneven ? 'Ответы пока не дают устойчивой оценки уровня. Для первой пробы выбирай более простой текст.' : `${levelDescriptions[current]}. Уровень — ориентир для выбора текста, а не сертификат CEFR.`}</p><p>Подбор опирается на устойчивые ответы от простых заданий к сложным. Одна сильная тема не перекрывает пробелы в базовых заданиях.</p>{profile.uneven && <p role="status">Результаты неоднородны: сложные задания получились лучше части базовых. Начни с более простого текста и повтори оценку позже.</p>}{mismatch && <p>Самооценка заметно отличается от ответов. Попробуй образец книги и оцени, понятны ли события без постоянного перевода.</p>}<details><summary>Как получился результат</summary><h3>По навыкам</h3>{assessment?.bySkill.map(row=><p key={row.skill}>{row.skill}: {row.correct} из {row.total}</p>)}<details><summary>По сложности заданий</summary>{assessment?.byLevel.map(row=><p key={row.level}>{row.level}: {row.correct} из 6</p>)}</details></details></> : <p>Прежний тест из шести вопросов не определяет A1–C1. Пройди расширенную оценку, чтобы получить уровень в профиле.</p>}
 <button className="text-button section" disabled={busy} onClick={begin}>{current?'Пройти заново':'Пройти расширенную оценку'}</button><details><summary>Ответы и объяснения</summary>{items.map((item,i)=><div key={i} className={styles.explanation}><p lang="en">{item.text}</p><p>{item.prompt}</p><p>Твой ответ: {profile.answers[i]===-1?'Не знаю':item.options[profile.answers[i]]}. Верный: {item.options[item.correct]}.</p><p>{item.explanation}</p></div>)}</details><p className="reader-note">Проверка чтения не оценивает речь, письмо и аудирование. C1 — верхняя граница заданий, C2 не определяется. Для подтверждённого общего уровня нужен стандартизированный экзамен.</p></section>
 <h2 className="section">Книги для тебя</h2>{recommendations.length && recommendations.every(row=>row.tooHard) ? <p>{profile.uneven ? 'До уточнения уровня попробуй образец. В каталоге пока только сложные оригиналы.' : 'В каталоге пока нет книг твоего уровня. Оригиналы ниже сложнее: открывай их только как пробу с переводом, начиная с образца.'}</p> : <p>Сначала уровень чтения, затем интересы и объём. Сложность книг — редакционный ориентир, а не сертификация CEFR.</p>}
 {recommendations.map(({book,guide,tooHard})=><article key={book.id} className={styles.recommendation}><p className="eyebrow muted">{tooHard?'Сложнее твоего уровня':current?'По твоему уровню':'Пробный отрывок'} · {bookLevelLabel(book)}</p><BookCard book={book}/><p>{guide.reason}</p><details><summary>Прочитать образец</summary><p lang="en" className={styles.passage}>{guide.sample}</p></details><Link className="secondary section" to="/book/$bookId" params={{bookId:book.id}}>Открыть книгу →</Link></article>)}<Link to="/profile" className="secondary section">В профиль</Link><Link to="/catalog" className="text-button section">Все книги</Link></>;
}
