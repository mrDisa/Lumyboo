import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useAccount } from '../lib/auth';
import { accountDatabase } from '../lib/account-reading';
import { db, type LocalDatabase } from '../lib/db';
import { staticHost } from '../lib/hosting';
import { bands, questions, recommendReading, saveReadingProfile, type ReadingProfile } from '../lib/reading-placement';
import { Cover } from '../components/ui';
import { books } from './Library';
import styles from './ReadingLevel.module.css';

export function ReadingLevel() {
 const account = useAccount();
 const owner = !staticHost ? account.session?.user.id ?? account.localAccount?.id : undefined;
 if (!staticHost && account.checking) return <p role="status">Проверяем вход…</p>;
 if (!staticHost && account.error && !owner) return <><p role="alert">Не удалось проверить вход. Открой профиль и попробуй ещё раз.</p><Link to="/profile" className="secondary">Открыть профиль</Link></>;
 const store = owner ? accountDatabase(owner) : db;
 return <ReadingPlacement key={store.name} store={store} />;
}
function ReadingPlacement({ store }: { store: LocalDatabase }) {
 const data = useLiveQuery(async () => {
  try { return { profile: await store.readingProfiles.get('reading'), error: false }; }
  catch { return { profile: undefined, error: true }; }
 }, [store]);
 const [testing, setTesting] = useState(false);
 const [step, setStep] = useState(0);
 const [answers, setAnswers] = useState<(number | null)[]>(questions.map(() => null));
 const [genre, setGenre] = useState('');
 const [format, setFormat] = useState<ReadingProfile['format']>('any');
 const [length, setLength] = useState<NonNullable<ReadingProfile['length']>>('any');
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const heading = useRef<HTMLHeadingElement>(null);
 useEffect(() => { if (testing || data?.profile) heading.current?.focus(); }, [testing, step, data?.profile?.completedAt]);
 function begin() {
  setAnswers(questions.map(() => null)); setStep(0); setError('');
  setGenre(data?.profile?.genre ?? ''); setFormat(data?.profile?.format ?? 'any'); setLength(data?.profile?.length ?? 'any'); setTesting(true);
 }
 async function finish() {
  if (answers.some(answer => answer === null)) return;
  setBusy(true); setError('');
  try { await saveReadingProfile(answers as number[], genre, format, store, length); setTesting(false); }
  catch { setError('Не удалось сохранить результат. Ответы остались на экране — попробуй ещё раз.'); }
  finally { setBusy(false); }
 }
 if (!data) return <p role="status">Открываем подбор книг…</p>;
 if (data.error) return <p role="alert">Не удалось открыть сохранённый результат. Открой эту страницу ещё раз.</p>;
 const profile = data.profile;
 const question = questions[step];
 const recommendations = profile ? recommendReading(books, profile) : [];
 const matchingPreference = profile && recommendations.some(({book,guide}) => (!profile.genre || book.genre === profile.genre) && (profile.format === 'any' || guide.format === profile.format) && (!profile.length || profile.length === 'any' || (profile.length === 'shorter') === (guide.wordCount <= 60000)));
 return <div className={styles.page}><Link to="/catalog" className="text-button">В каталог</Link><h1 ref={heading} tabIndex={-1}>{testing ? step < questions.length ? 'Пробуем читать' : 'Что тебе интересно?' : 'Твоя следующая история'}</h1>
  <p className="description">Короткая предварительная оценка чтения. Она помогает выбрать пробный текст, не определяет общий уровень CEFR и не заменяет языковой экзамен.</p>
  <p className="reader-note">{store.scope === 'guest' ? 'Гостевой результат' : 'Результат аккаунта'} · только на этом устройстве</p>
  {error && <p role="alert">{error}</p>}
  {testing ? <>
   {question ? <section className={styles.question} aria-label={`Задание ${step + 1}`}><p className={styles.progress}>Задание {step + 1} из {questions.length} · {question.skill}</p><p lang="en" className={styles.passage}>{question.text}</p><h2>{question.prompt}</h2><div className={styles.choices} role="group" aria-label="Варианты ответа">{[...question.options, 'Не знаю'].map((option,i) => {
    const value = i === question.options.length ? -1 : i;
    return <button key={i} className="secondary" aria-pressed={answers[step] === value} onClick={() => setAnswers(previous => previous.map((answer,index) => index === step ? value : answer))}>{option}</button>;
   })}</div><div className={styles.actions}><button className="secondary" disabled={step === 0} onClick={() => setStep(step - 1)}>Назад</button><button className="primary" disabled={answers[step] === null} onClick={() => setStep(step + 1)}>Далее</button></div></section> : <section className={styles.question}>
    <p>Учтём интерес, формат и объём вместе со сложностью. Любую книгу можно выбрать в каталоге.</p>
    <label htmlFor="reading-genre">Жанр</label><select id="reading-genre" value={genre} disabled={busy} onChange={event => setGenre(event.target.value)}><option value="">Любой жанр</option>{[...new Set(books.filter(book => book.language === 'en').map(book => book.genre))].map(value => <option key={value}>{value}</option>)}</select>
    <label htmlFor="reading-format">Формат чтения</label><select id="reading-format" value={format} disabled={busy} onChange={event => setFormat(event.target.value as ReadingProfile['format'])}><option value="any">Любой формат</option><option value="stories">Отдельные рассказы</option><option value="continuous">Цельная книга</option></select>
    <label htmlFor="reading-length">Объём текста</label><select id="reading-length" value={length} disabled={busy} onChange={event => setLength(event.target.value as NonNullable<ReadingProfile['length']>)}><option value="any">Любой объём</option><option value="shorter">До 60 000 слов</option><option value="longer">Больше 60 000 слов</option></select>
    <p className="description">В оригинальной классике встречаются редкие слова. Рассказ короче романа, но не обязательно проще по языку.</p><div className={styles.actions}><button className="secondary" disabled={busy} onClick={() => setStep(step - 1)}>Назад</button><button className="primary" disabled={busy} onClick={() => void finish()}>{busy ? 'Сохраняем…' : 'Подобрать книги'}</button></div>
   </section>}
   {profile && <button className="text-button" disabled={busy} onClick={() => setTesting(false)}>К сохранённому результату</button>}
  </> : profile ? <>
   <section className={styles.result} aria-label="Результат оценки"><span className="eyebrow muted">Твой ориентир</span><h2>{bands[profile.band]}</h2><p>Верных ответов: {profile.score} из {questions.length}. Дата: {new Date(profile.completedAt).toLocaleDateString('ru-RU')}.</p><p>{profile.band === 'start' ? 'Пока лучше пробовать короткие понятные тексты. В каталоге ещё нет адаптированных книг для первых шагов: варианты ниже могут оказаться трудными. Начни с образца и реши, хочется ли продолжать.' : profile.band === 'supported' ? 'Попробуй сюжетную прозу с опорой на контекст. Сначала прочитай образец: старые слова и обороты могут потребовать перевода.' : 'В этих заданиях ты справился с более сложными связями в тексте. Попробуй оригинальную прозу, но сначала оцени образец: шесть заданий не гарантируют лёгкого чтения всей книги.'}</p><button className="text-button" onClick={begin}>Пройти заново</button>
   <details><summary>Посмотреть ответы и объяснения</summary>{questions.map((item,i) => <div key={i} className={styles.explanation}><p lang="en">{item.text}</p><p>{item.prompt}</p><p>Твой ответ: {profile.answers[i] === -1 ? 'Не знаю' : item.options[profile.answers[i]]}. Верный: {item.options[item.correct]}.</p><p>{item.explanation}</p></div>)}</details></section>
   <h2 className="section">Попробуй отрывок</h2><p className="description">Подбор по ответам, жанру, формату и объёму. Оценка сложности — ориентир по языку оригинала, а не присвоенный книге CEFR.</p>
   {!matchingPreference && <p>Среди ближайших вариантов нет точного совпадения по жанру, формату и объёму. Другие книги можно выбрать в каталоге.</p>}
   {recommendations.length ? recommendations.map(({book,guide}) => <article key={book.id} className={styles.recommendation}><div className={styles.bookHeading}><Cover id={book.cover} title={book.title} /><div><h3>{book.title}</h3><p>{book.author}</p><small>{book.genre} · {guide.format === 'stories' ? 'Сборник рассказов' : 'Цельная книга'} · около {guide.wordCount.toLocaleString('ru-RU')} слов</small></div></div><p>{guide.reason}</p><p className="reader-note">{guide.difficulty === 'supported' ? 'С опорой на контекст и перевод' : 'Для внимательного чтения сложного текста'}{profile.genre && book.genre === profile.genre ? ' · выбранный жанр' : ''}{profile.format !== 'any' && guide.format === profile.format ? ' · выбранный формат' : ''}{profile.length && profile.length !== 'any' && (profile.length === 'shorter') === (guide.wordCount <= 60000) ? ' · выбранный объём' : ''}</p><details><summary>Прочитать образец</summary><p lang="en" className={styles.passage}>{guide.sample}</p><small>Глава {guide.chapter + 1}. Фрагмент из доступного издания.</small></details><Link className="secondary section" to="/book/$bookId" params={{bookId:book.id}}>Открыть книгу</Link></article>) : <p>Подходящие издания сейчас недоступны. Выбери любую книгу в каталоге.</p>}
   <Link className="secondary section" to="/catalog">Все книги</Link>
  </> : <section className={styles.result}><h2>С чего начать?</h2><p>Шесть коротких заданий: слова, грамматика и понимание текста. Отвечай без словаря; если не уверен, выбери «Не знаю».</p><button className="primary section" onClick={begin}>Начать оценку</button><p className="description">Результат сохранится после последнего шага. Книги доступны и без оценки.</p></section>}
 </div>;
}
