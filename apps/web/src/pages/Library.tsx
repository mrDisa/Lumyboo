import { useReadingProfile } from '../lib/use-reading-profile';
import journey from './Journey.module.css';
import { bookLevels, bookFitsLevel, profileLevel, recommendReading, bookGuide, bookLevelLabel } from '../lib/reading-placement';
import { useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import catalog from '../data/catalog.json';
import { useAccount } from '../lib/auth';
import { accountDatabase } from '../lib/account-reading';
import { db, toggleShelf } from '../lib/db';
import { type Book, downloadBook, removeDownload } from '../lib/books';
import { catalogWorks, englishOriginals, editionsOf, editionLabel, languageName } from '../lib/book-editions';
import { assetUrl, staticHost } from '../lib/hosting';
import { useApp } from '../lib/context';
import { Cover, Empty, Icon, Modal } from '../components/ui';
import { TodayPlan } from '../components/TodayPlan';
import { latestReadingPosition } from '../lib/today-plan';
import { BookCard } from '../components/BookCard';
import styles from './Catalog.module.css';
import home from './Home.module.css';
export const books = catalog as Book[];
function useReadingEntry(bookId: string, latest = false, suggestedBookId?: string) {
  const account = useAccount();
  const owner = !staticHost ? account.session?.user.id ?? account.localAccount?.id : undefined;
  const store = owner ? accountDatabase(owner) : db;
  const fallbackBookId = latest && owner ? suggestedBookId ?? englishOriginals(books)[0]?.id ?? bookId : bookId;
  const [attempt, setAttempt] = useState(0);
  const snapshot = useLiveQuery(async () => {
    try {
      const position = latest ? await latestReadingPosition(store, books) : await store.positions.get(bookId);
      return { scope: store.scope, bookId: position?.bookId ?? fallbackBookId, position, error: false };
    } catch { return { scope: store.scope, bookId: fallbackBookId, position: undefined, error: true }; }
  }, [store, bookId, fallbackBookId, latest, attempt]);
  // Dexie can retain the previous result while the new owner's query runs.
  const selectedBook = latest && snapshot?.scope === store.scope && books.some(book => book.id === snapshot.bookId) ? snapshot.bookId : fallbackBookId;
  const position = snapshot?.scope === store.scope && snapshot.bookId === selectedBook ? snapshot.position : undefined;
  return { ready: snapshot?.scope === store.scope, error: snapshot?.scope === store.scope && snapshot.error, retry: () => setAttempt(value=>value+1), position, bookId: selectedBook, store, accountMode: !!owner, checking: !staticHost && account.checking, unavailable: !staticHost && !!account.error && !owner };
}
function ReadingEntry({ entry, bookId, label }: { entry: ReturnType<typeof useReadingEntry>; bookId: string; label: string }) {
  if (entry.checking) return <button className="primary" disabled>Проверяем вход…</button>;
  if (entry.unavailable) return <Link className="primary" to="/profile">Проверить вход<Icon name="arrow" /></Link>;
  if (!entry.ready) return <p role="status">Восстанавливаем место…</p>;
  if (entry.error) return <p role="alert">Не удалось открыть сохранённое место. <button className="text-button" onClick={entry.retry}>Повторить</button></p>;
  return <Link className="primary" to={entry.accountMode ? '/account/read/$bookId' : '/read/$bookId'} params={{ bookId }}>{label}<Icon name="arrow" /></Link>;
}
export function Home() {
  const { settings } = useApp();
  const readingProfile = useReadingProfile();
  const { profile } = readingProfile;
  const suggested = profile ? recommendReading(books, profile).find(row=>!row.tooHard)?.book : undefined;
  const fallback = books.find(b => b.id === settings.currentBook) ?? suggested ?? englishOriginals(books)[0] ?? books.find(book => book.kind === 'full') ?? books[0];
  const reading = useReadingEntry(fallback.id, true, suggested?.id);
  const current = books.find(book => book.id === reading.bookId) ?? fallback;
  const position = reading.checking || reading.unavailable ? undefined : reading.position;
  const continuing = position?.version === current.version;
  if (reading.checking) return <p role="status">Проверяем вход…</p>;
  if (reading.unavailable) return <><h1>Продолжим чтение?</h1><p>Не удалось проверить вход.</p><Link className="primary" to="/profile">Проверить вход</Link></>;
  if (!reading.ready) return <p role="status">Восстанавливаем твою библиотеку…</p>;
  if (reading.error) return <><h1>Твоя библиотека</h1><p role="alert">Не удалось загрузить сохранённое место.</p><button className="primary" onClick={reading.retry}>Повторить</button></>;
  const level = profile && !profile.uneven ? profileLevel(profile) : undefined;
  const draft = readingProfile.draft;
  return <div className={home.page}>
    <header className={home.header}><span className="eyebrow muted">{settings.name ? `Привет, ${settings.name}` : 'Твоё время для английского'}</span><h1>{continuing ? <>Продолжим<br/><em>историю?</em></> : <>Одна история.<br/><em>Каждый день.</em></>}</h1><p>{continuing ? 'Несколько страниц — в твоём ритме.' : 'Выбери посильную книгу и начни с первой страницы.'}</p></header>
    {continuing ? <section className={home.current} aria-label="Вернуться к книге"><div className={home.book}><Cover id={current.cover} title={current.title}/><div><span className="eyebrow muted">Ты читаешь</span><h2>{current.title}</h2><p>{current.author}</p><small>Глава {position.chapter + 1}{bookLevelLabel(current) && ` · ${bookLevelLabel(current)}`}</small></div></div><ReadingEntry entry={reading} bookId={current.id} label="Продолжить чтение"/><Link className="text-button" to="/book/$bookId" params={{bookId:current.id}}>О книге и образец →</Link></section> : <section className={home.start} aria-label="С чего начать"><span className={home.step}><Icon name={draft ? 'clock' : level ? 'books' : 'spark'}/></span><h2>{draft ? 'Продолжим знакомство?' : level ? 'Выбери свою историю' : 'Найдём твою историю'}</h2><p>{draft ? `Уже сохранено ответов: ${draft.answers.filter(answer=>answer!==null).length} из 30. Начинать заново не нужно.` : level ? `Твой ориентир в чтении — ${level === 'pre-A1' ? 'до A1' : level}. Открой каталог, посмотри подбор и попробуй образец.` : 'Оценка чтения поможет выбрать книгу по твоему английскому. Её можно пройти сейчас или начать с каталога.'}</p><Link className="primary" to={draft || !level ? '/reading-level' : '/catalog'}>{draft ? 'Продолжить оценку' : level ? 'Выбрать книгу' : 'Подобрать первую книгу'}<Icon name="arrow"/></Link>{!level && !draft && <Link className="text-button" to="/catalog">Выбрать самому без оценки</Link>}</section>}
    {continuing && <TodayPlan key={reading.store.scope} store={reading.store} bookId={current.id} continuing compact/>}
    <nav className={home.links} aria-label="Для чтения">{(continuing || draft) && <Link to="/catalog"><span className={home.linkIcon}><Icon name="books"/></span><span><strong>Выбрать историю</strong><small>Подбор и все книги</small></span><Icon name="chevron"/></Link>}<Link to="/vocabulary"><span className={home.linkIcon}><Icon name="book"/></span><span><strong>Мой словарь</strong><small>Сохранённые слова и повторение</small></span><Icon name="chevron"/></Link></nav>
    {continuing && draft && <Link className={home.note} to="/reading-level">Продолжить незавершённую оценку →</Link>}
    <Link className={home.note} to="/profile">Мой прогресс и цель чтения →</Link>
  </div>;

}

export function Catalog() {
  const reading = useReadingProfile();
  const level = reading.profile && !reading.profile.uneven ? profileLevel(reading.profile) : undefined;
  const [mode, setMode] = useState<'auto' | 'for-you' | 'all' | 'shelf'>('auto');
  const view = mode === 'auto' ? level ? 'for-you' : 'all' : mode;
  const [query, setQuery] = useState('');
  const [genre, setGenre] = useState('Все');
  const [language, setLanguage] = useState('');
  const [selectedLevel, setSelectedLevel] = useState('');
  const shelf = useLiveQuery(() => db.shelf.toArray(), [], []);
  const shelfOnly = view === 'shelf';
  const available = shelfOnly ? books.filter(book => shelf.some(row => row.bookId === book.id)) : englishOriginals(books);
  const recommended = reading.profile && level ? recommendReading(books, reading.profile).filter(row => !row.tooHard).map(row => row.book) : [];
  const list = view === 'for-you' ? recommended : catalogWorks(available, query, genre, language).filter(book => !selectedLevel || bookFitsLevel(book, selectedLevel));
  const languages = [...new Set(available.flatMap(book => book.language ? [book.language] : []))];
  const filtered = !!query.trim() || genre !== 'Все' || !!language || !!selectedLevel;
  const emptyShelf = shelfOnly && shelf.length === 0;
  function resetFilters() { setQuery(''); setGenre('Все'); setLanguage(''); setSelectedLevel(''); }
  function chooseView(value: 'for-you' | 'all' | 'shelf') { resetFilters(); setMode(value); }
  function manualFilter() { if (view === 'for-you') setMode('all'); }
  return <div className={styles.catalog}>
    <header className={styles.intro}><h1>Выбери историю.</h1><p className="description">{level ? `Твой уровень чтения: ${level === 'pre-A1' ? 'до A1' : level}.` : 'Найди книгу по интересам или начни с оценки уровня.'} <Link className="text-button" to="/reading-level">{level ? 'Уточнить уровень →' : 'Подобрать по уровню →'}</Link></p></header>
    <div className={styles.tabs} role="group" aria-label="Раздел каталога">{([['for-you','Для тебя'],['all','Все книги'],['shelf','Моя полка']] as const).map(([value,label])=><button key={value} aria-pressed={view===value} onClick={()=>chooseView(value)}>{label}</button>)}</div>
    <div className={`search-wrap ${styles.search}`}><Icon name="search" /><input type="search" aria-label="Поиск книг" placeholder="Книга или автор" value={query} onChange={event=>{ manualFilter(); setQuery(event.target.value); }} />{query && <button className={styles.clear} aria-label="Очистить поиск" onClick={()=>setQuery('')}><Icon name="close" /></button>}</div>
    <details className={styles.filters}><summary>Другой уровень и жанр{filtered ? ' · есть фильтры' : ''}</summary><div className={styles.filterBody}>
      <fieldset><legend>Уровень книг</legend><div className={styles.levels}>{['',...bookLevels].map(value=><button key={value} type="button" aria-pressed={selectedLevel===value} onClick={()=>{manualFilter();setSelectedLevel(value);}}>{value || 'Любой'}</button>)}</div></fieldset>
      <fieldset><legend>Жанр</legend><div className={styles.genres}>{['Все',...new Set(available.map(book=>book.genre))].map(value=><button key={value} type="button" aria-pressed={genre===value} onClick={()=>{manualFilter();setGenre(value);}}>{value}</button>)}</div></fieldset>
      {languages.length > 1 && <fieldset><legend>Язык текста</legend><div className={styles.genres}>{['',...languages].map(code=><button key={code} type="button" aria-pressed={language===code} onClick={()=>{manualFilter();setLanguage(code);}}>{code ? languageName(code) : 'Все языки'}</button>)}</div></fieldset>}
    </div></details>
    <section className={styles.results} aria-label="Результаты поиска">
      <div className={styles.heading}><div><span className="eyebrow muted">{view==='for-you' ? 'По твоему уровню' : shelfOnly ? 'На этом устройстве' : filtered ? 'По твоему запросу' : 'Английские оригиналы'}</span><h2>{view==='for-you' ? 'Подходящие книги' : shelfOnly ? 'Твоя полка' : filtered ? 'Найдено' : 'Все книги'}</h2></div><span className={styles.resultCount} role="status">{list.length}</span></div>
      {view==='for-you' && reading.checking ? <p role="status">Проверяем вход…</p> : view==='for-you' && !reading.loaded && !reading.unavailable ? <p role="status">Подбираем книги…</p> : view==='for-you' && (!level || !list.length) ? <div className={styles.empty}><h3>{level ? 'Посильные книги ещё впереди' : 'Узнаем твой уровень?'}</h3><p>{level ? `В каталоге пока нет книг для ${level === 'pre-A1' ? 'первых шагов' : level}. Можно посмотреть более сложные оригиналы и сначала попробовать образец.` : 'Пройди оценку чтения — здесь появится персональный подбор. Все книги доступны и без неё.'}</p><button className="primary" onClick={()=>chooseView('all')}>Посмотреть все книги<Icon name="arrow" /></button>{!level && <Link className="text-button" to="/reading-level">Перейти к оценке</Link>}</div> : <>
        {filtered && <div className={styles.selection}><span>{genre === 'Все' ? 'Все жанры' : genre}{language && ` · ${languageName(language)}`}{selectedLevel && ` · ${selectedLevel}`}{query.trim() && ` · «${query.trim()}»`}</span><button className="text-button" onClick={resetFilters}>Сбросить фильтры</button></div>}
        {list.length ? <div className="book-grid">{list.map(book=><BookCard key={book.id} book={book}/>)}</div> : <div className={styles.empty}><h3>{emptyShelf ? 'Твоя первая история' : 'Пока без совпадений'}</h3><p>{emptyShelf ? 'Добавь книгу на полку с её страницы — она появится здесь.' : selectedLevel && !catalogWorks(available).some(book=>bookFitsLevel(book,selectedLevel)) ? 'Для этого уровня книг пока нет. Попробуй другой уровень или убери фильтры.' : 'Попробуй другое название, автора или убери фильтры.'}</p><button className="primary" onClick={()=>{resetFilters();if(emptyShelf)setMode('all');}}>{emptyShelf ? 'Выбрать книгу' : 'Сбросить фильтры'}<Icon name="arrow" /></button></div>}
      </>}
    </section>
    <Link className={`text-button ${styles.downloads}`} to="/downloads"><Icon name="download" />Скачанные книги<Icon name="arrow" /></Link>
  </div>;

}
export function BookDetail() {
  const { bookId } = useParams({ strict: false });
  return <BookDetailEdition key={bookId} bookId={bookId} />;
}
function BookDetailEdition({ bookId }: { bookId?: string }) {
  const book = books.find(b => b.id === bookId);
  const reading = useReadingEntry(bookId ?? '');
  const { profile } = useReadingProfile();
  const position = reading.checking || reading.unavailable ? undefined : reading.position;
  const continuing = !!book && position?.version === book.version;
  const saved = useLiveQuery(() => db.shelf.get(bookId ?? ''), [bookId]);
  const downloaded = useLiveQuery(() => db.downloads.get(bookId ?? ''), [bookId]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [removing, setRemoving] = useState(false);
  const { act } = useApp();
  if (!book) return <Empty>Книга не найдена. <Link to="/catalog">Вернуться в каталог</Link></Empty>;
  async function download() {
    setBusy(true); setProgress(0);
    await act(() => downloadBook(book!, setProgress), 'Книга скачана. Можно читать без сети.');
    setBusy(false);
  }
  async function remove() {
    setBusy(true);
    if (await act(() => removeDownload(book!), 'Загрузка удалена. Позиция и закладки сохранены.')) setRemoving(false);
    setBusy(false);
  }
  const guide = bookGuide(book);
  const harder = !!profile && recommendReading([book],profile).some(row=>row.tooHard);
  const format = book.kind === 'fixture' ? 'Полная тестовая книга' : book.kind === 'full' ? 'Полный текст' : 'Только фрагмент';
  return <>
    <Link className="text-button" to="/catalog">← Каталог</Link>
    <article className="book-presentation section">
      <div className="book-presentation-art"><Cover id={book.cover} title={book.title} /><span className="tag">{format}</span></div>
      <div className="book-presentation-title"><span className="eyebrow muted">{book.genre} · {book.year}</span><h1>{book.title}</h1><p>{book.author}</p></div>
      {book.language && <p className="book-resume">{editionLabel(book)}{book.translator && ` · ${book.translator}`}</p>}
      {editionsOf(book, books).length > 1 && <nav className={styles.editions} aria-label="Язык книги">{editionsOf(book, books).map(edition => <Link key={edition.id} to="/book/$bookId" params={{ bookId: edition.id }} className="pill" aria-current={edition.id === book.id ? 'page' : undefined}>{editionLabel(edition)}{edition.translator && ` · ${edition.translator}`}</Link>)}</nav>}

      {guide && <section className={journey.sample} aria-label="Перед чтением"><span className="eyebrow muted">{bookLevelLabel(book)} · ориентир чтения</span><p>{harder ? 'Эта книга сложнее твоего текущего уровня. Сначала попробуй образец.' : guide.reason}</p><details><summary>Прочитать образец</summary><p lang="en">{guide.sample}</p><small>Понятно, кто что делает, без перевода каждой строки? Можно начинать. Если тяжело — попробуй другую книгу.</small></details></section>}
      <ReadingEntry entry={reading} bookId={book.id} label={continuing ? 'Продолжить чтение' : 'Начать читать'} />
      {continuing && <p className="book-resume" role="status">{reading.accountMode ? 'Место аккаунта на устройстве' : 'Гостевое место на устройстве'} · глава {position.chapter + 1}</p>}
      <button className="secondary book-shelf" aria-pressed={!!saved} onClick={() => void act(() => toggleShelf(book.id))}><Icon name="books" />{saved ? 'На полке · убрать' : 'Добавить на полку'}</button>
      {book.sourceNotice && <section className="source-license" aria-label="Условия источника"><p>{book.sourceNotice}</p>{book.licenseUrl && <a href={book.licenseUrl.startsWith('/') ? assetUrl(book.licenseUrl) : book.licenseUrl} target="_blank" rel="noreferrer">Project Gutenberg · полные условия ↗</a>}</section>}
    </article>
    <section className="book-about section"><h2>Об истории</h2><p className="description">{book.description}</p></section>
    <section className="book-offline section" aria-label="Загрузка книги">
      <div className="book-offline-heading"><span className="profile-section-icon"><Icon name="books" /></span><div><strong>{downloaded ? 'Текст на устройстве' : 'Возьми с собой'}</strong><small>{Math.ceil((downloaded?.bytes ?? book.bytes) / 1024)} КБ · {downloaded ? 'скачано' : 'для чтения без сети'}</small></div></div>
      {busy && !removing && <div className="book-download-progress" role="progressbar" aria-label="Загрузка и проверка текста" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span style={{ width: `${progress}%` }} /></div>}
      <button className="secondary section" disabled={busy} onClick={() => downloaded ? setRemoving(true) : void download()}>{busy && !removing ? `Загрузка и проверка · ${progress}%` : downloaded ? 'Удалить загрузку' : 'Скачать текст'}{!downloaded && !busy && <Icon name="arrow" />}</button>
      <p className="reader-note book-download-status" role="status">{downloaded ? 'Сохранено на устройстве' : busy ? 'Сохраняем текст…' : 'Скачай, пока есть сеть'}</p>
      <details className="goal-details"><summary>Как хранится книга</summary><p className="description">Браузер может освободить место — наличие текста проверяется при запуске. Удаление загрузки оставляет позиции и закладки на устройстве.</p></details>
    </section>
    <details className="goal-details book-edition section"><summary>Об издании и источниках</summary><p className="description">{book.rights}</p><div className="book-source-links">{book.sourceUrl && <a href={book.sourceUrl} target="_blank" rel="noreferrer">Источник текста ↗</a>}{book.licenseUrl && <a href={book.licenseUrl.startsWith('/') ? assetUrl(book.licenseUrl) : book.licenseUrl} target="_blank" rel="noreferrer">Условия использования ↗</a>}{book.coverSourceUrl && <a href={book.coverSourceUrl} target="_blank" rel="noreferrer">Печатное издание ↗</a>}</div></details>
    {removing && <Modal title="Удалить загрузку?" close={() => { if (!busy) setRemoving(false); }}><h3>{book.title}</h3><p className="description section">Текст придётся скачать заново. Позиция и закладки останутся на устройстве.</p><button className="primary section" disabled={busy} onClick={() => void remove()}>{busy ? 'Удаляем…' : 'Удалить загрузку'}</button><button className="secondary section" disabled={busy} onClick={() => setRemoving(false)}>Оставить книгу</button></Modal>}
  </>;
}
