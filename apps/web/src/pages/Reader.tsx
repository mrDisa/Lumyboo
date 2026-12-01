import { createPortal } from 'react-dom';
import { randomId } from '../lib/random-id';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useAccount, getSession, type AccountSession } from '../lib/auth';
import { loadAccountPositions, samePosition, type ReadingLocator } from '../lib/positions';
import { loadAccountBookmarkState } from '../lib/bookmarks';
import { createReaderBookmarkSave } from '../lib/reader-bookmark-save';
import { accountDatabase, prepareAccountBook, resumeLocalAccountBook, validReadingLocator } from '../lib/account-reading';
import { Link, useParams, useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { books } from './Library';
import { SourceLicense } from '../components/SourceLicense';
import type { BookContent } from '../lib/books';
import { bookQueryOptions } from '../lib/book-query';
import { db, setSettings, toggleBookmark, bookmarkId, loadPosition, savePosition, saveReadingSession, deleteBookmark, type ReadingSession, type Position, type LocalDatabase } from '../lib/db';
import { protectReading } from '../lib/update-guard';
import { ownReading } from '../lib/reading-ownership';
import { DailyGoalCard } from '../components/DailyGoal';
import { useDailyGoal } from '../lib/use-daily-goal';
import { ReadingClock, localDay } from '../lib/reading';
import { createReadingSessionRecorder } from '../lib/reading-session-recorder';
import { createCoverageRecorder, sampleVisibleText, saveReadingCoverage } from '../lib/reading-coverage';
import { useApp } from '../lib/context';
import { Empty, Icon, Modal } from '../components/ui';
import styles from './Reader.module.css';
import { createReaderPositionSave } from '../lib/reader-position-save';
import { ReadingSummary } from '../components/ReadingSummary';
import { ReaderNotice, ReaderSaveError, ReaderPlaces } from '../components/ReaderRecovery';
import { ReaderTime } from '../components/ReaderTime';
import { ReaderContents } from '../components/ReaderContents';
import { ReaderSettings } from '../components/ReaderSettings';
import { ReaderBookmarks } from '../components/ReaderBookmarks';
import { ReceiveReaderCoverage } from '../components/ReceiveReaderCoverage';
import { SelectableReaderText } from '../components/SelectableReaderText';
import { ReaderPhraseCard, ReaderPhrases } from '../components/ReaderPhrases';
import { phraseMatchesContent, type TextPick } from '../lib/reader-phrases';
export function AccountReader() { return <Reader accountMode />; }
export function Reader({ accountMode = false }: { accountMode?: boolean }) {
  const { bookId } = useParams({ strict: false }); const book = books.find(b => b.id === bookId);
  const query = useQuery(bookQueryOptions(book));
  if (!book) return <Empty>Книга не найдена. <Link to="/catalog">В каталог</Link></Empty>;
  if (query.isPending) return <Empty>Открываем историю…</Empty>;
  if (query.isError) return <ReaderNotice icon="books" title="Текст не открылся" detail={query.error.message} alert><p>Попробуй открыть книгу ещё раз или проверь её загрузку.</p><button className="primary" onClick={() => void query.refetch()}>Попробовать снова</button><Link className="secondary" to="/book/$bookId" params={{ bookId: book.id }}>Вернуться к книге</Link></ReaderNotice>;
  if (accountMode) return <AccountReaderGate content={query.data} bookId={book.id} title={book.title} author={book.author} excerpt={book.kind === 'excerpt'} fixture={book.kind === 'fixture'} />;
  return <ReadingOwnership key={book.id} source={db} bookId={book.id}>{registerSave => <ReaderContent content={query.data} bookId={book.id} title={book.title} author={book.author} excerpt={book.kind === 'excerpt'} fixture={book.kind === 'fixture'} registerSave={registerSave} />}</ReadingOwnership>;
}
type ReaderProps = { content: BookContent; bookId: string; title: string; author: string; excerpt: boolean; fixture: boolean };
type RegisterSave = (save: () => Promise<void>) => void;
function ReadingOwnership({ source, bookId, children }: { source: LocalDatabase; bookId: string; children: (registerSave: RegisterSave) => ReactNode }) {
 const { notify } = useApp();
 const [state, setState] = useState<'opening' | 'ready' | 'busy' | 'error'>('opening');
 const [error, setError] = useState(''); const [attempt, setAttempt] = useState(0);
 const save = useRef<() => Promise<void>>(async () => {});
 const registerSave = useCallback<RegisterSave>(callback => { save.current = callback; }, []);
 useEffect(() => ownReading(source.scope, bookId, () => save.current(), () => setState('ready'), () => setState('busy'), error => {
  const message = error instanceof Error ? error.message : 'Не удалось защитить место чтения.';
  setError(message); setState('error'); notify(message);
 }), [source, bookId, attempt]);
 if (state === 'ready') return children(registerSave);
 return <ReaderNotice icon={state === 'busy' ? 'copy' : 'books'} title={state === 'busy' ? 'Книга в другой вкладке' : state === 'error' ? 'Чтение не открылось' : 'Открываем книгу…'} detail={state === 'error' ? error : undefined} alert={state === 'error'}>{state === 'busy' && <p>Сохрани и закрой читалку в той вкладке, затем вернись сюда.</p>}{state !== 'opening' && <button className="primary" onClick={() => { setState('opening'); setAttempt(value => value + 1); }}>Попробовать снова</button>}<Link className="secondary" to={source.scope === 'guest' ? '/catalog' : '/profile'}>Вернуться {source.scope === 'guest' ? 'в каталог' : 'в профиль'}</Link></ReaderNotice>;
}
function AccountReaderGate(props: ReaderProps) {
 const account = useAccount();
 if (account.checking) return <Empty>Проверяем вход…</Empty>;
 if (account.localAccount) return <ReadingOwnership key={`local:${account.localAccount.id}:${props.bookId}`} source={accountDatabase(account.localAccount.id)} bookId={props.bookId}>{registerSave => <LocalAccountReader {...props} accountId={account.localAccount!.id} registerSave={registerSave} />}</ReadingOwnership>;
 if (!account.session) return <Empty><p>{account.error ? 'Не удалось проверить вход. Для открытия данных аккаунта подключись к сети.' : 'Войди, чтобы открыть своё место аккаунта.'}</p><Link className="secondary section" to="/login">Войти</Link><Link className="secondary section" to="/read/$bookId" params={{ bookId: props.bookId }}>Читать как гость</Link></Empty>;
 const session = account.session;
 return <ReadingOwnership key={`${session.user.id}:${props.bookId}`} source={accountDatabase(session.user.id)} bookId={props.bookId}>{registerSave => <AccountReaderStart {...props} session={session} registerSave={registerSave} />}</ReadingOwnership>;
}
function LocalAccountReader(props: ReaderProps & { accountId: string; registerSave: RegisterSave }) {
 const [ready, setReady] = useState(false); const [error, setError] = useState('');
 const store = accountDatabase(props.accountId);
 async function open() {
  try { await resumeLocalAccountBook(store, props.content, true); setReady(true); }
  catch (error) { setError(error instanceof Error ? error.message : 'Не удалось открыть место на устройстве.'); }
 }
 if (ready) return <ReaderContent {...props} source={store} localOnly />;
 return <ReaderNotice icon="monitor" title="Чтение на устройстве"><p>Место и закладки этого аккаунта доступны здесь. Изменения сохранятся на устройстве.</p><div className={styles.recoveryHint}><Icon name="profile" /><span>Вход не проверен<small>Для обмена с аккаунтом подключись к сети.</small></span></div><button className="primary" onClick={() => void open()}>Продолжить на устройстве<Icon name="arrow" /></button>{error && <p role="alert">{error}</p>}<Link className="secondary" to="/profile">В профиль</Link></ReaderNotice>;
}
function AccountReaderStart(props: ReaderProps & { session: AccountSession; registerSave: RegisterSave }) {
 const store = accountDatabase(props.session.user.id);
 const preparation = useRef<Promise<void>>(Promise.resolve());
 const saveAccountPosition = useRef<(() => Promise<void>) | undefined>(undefined);
 useEffect(() => { props.registerSave(() => preparation.current); }, [props.registerSave]);
 const [attempt, setAttempt] = useState(0);
 const [ready, setReady] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const starting = useRef(false);
 const query = useQuery({ queryKey: ['account-reader-start', props.session.user.id, props.bookId, attempt], gcTime: 0, retry: false, networkMode: 'always', queryFn: async ({ signal }) => {
  const [positions, bookmarks, local, savedChoice] = await Promise.all([loadAccountPositions(props.session.user.id, signal), loadAccountBookmarkState(props.session.user.id, signal), store.positions.get(props.bookId), store.positionChoices.get(props.bookId)]);
  return { remote: positions.positions.find(p => p.bookId === props.bookId), bookmarks: bookmarks.bookmarks, local, savedChoice };
 } });
 const data = query.data;
 const remoteValid = !!data?.remote && validReadingLocator(data.remote, props.content);
 const localValid = !!data?.local && validReadingLocator(data.local, props.content);
 const describe = (position: ReadingLocator | undefined) => {
  if (!position) return 'нет сохранённого места';
  if (!validReadingLocator(position, props.content)) return 'место прежнего издания';
  const index = props.content.chapters[position.chapter].paragraphs.findIndex(p => p.id === position.paragraph);
  return `глава ${position.chapter + 1}, абзац ${index + 1}, ${Math.round(position.offset * 100)}% абзаца`;
 };
 const requiresChoice = !!data && (!!data.savedChoice || !!data.local && remoteValid && !samePosition(data.local, data.remote) || !!data.remote && !remoteValid);
 function start(useRemote: boolean) {
  if (!data || busy) return;
  setBusy(true); setError('');
  preparation.current = (async () => {
  try {
   const current = await getSession();
   if (current?.user.id !== props.session.user.id) throw new Error('Аккаунт изменился. Открой книгу из профиля заново.');
   await prepareAccountBook(store, props.content, data.remote, data.bookmarks.filter(b => !b.deleted), useRemote, data.local);
   const savePosition = createReaderPositionSave(store, props.content, data.remote);
   const saveBookmarks = await createReaderBookmarkSave(store, props.content, data.bookmarks);
   let positionSaved = false;
   saveAccountPosition.current = async () => {
    if (!positionSaved) { await savePosition(); positionSaved = true; }
    await saveBookmarks();
   };
   setReady(true);
  } catch (error) { setError(error instanceof Error ? error.message : 'Не удалось подготовить чтение. Открой книгу заново.'); }
  finally { setBusy(false); }
  })();
  return preparation.current;
 }
 async function startLocal() {
  if (busy) return;
  setBusy(true); setError('');
  try { await resumeLocalAccountBook(store, props.content); setReady(true); }
  catch (error) { setError(error instanceof Error ? error.message : 'Не удалось открыть место на устройстве.'); }
  finally { setBusy(false); }
 }
 useEffect(() => { if (data && !requiresChoice && !starting.current) { starting.current = true; void start(!data.local && remoteValid); } }, [data, requiresChoice]);
 if (ready) return <ReaderContent {...props} source={store} saveAccountPosition={saveAccountPosition.current} />;
 if (query.isError) return <ReaderNotice icon="bookmark" title="Место аккаунта недоступно" detail={query.error.message} alert><p>Если ты уже читал это издание здесь, можно открыть место и закладки на устройстве.</p><button className="primary" disabled={busy || query.isFetching} aria-busy={busy} onClick={() => void startLocal()}>Продолжить на устройстве<Icon name="arrow" /></button>{error && <p role="alert">{error}</p>}<button className="secondary" disabled={busy || query.isFetching} onClick={() => { setError(''); void query.refetch(); }}>Повторить загрузку аккаунта</button><Link className="secondary" to="/profile">В профиль</Link><p className={styles.timeCaption}>Для проверки входа и обмена с аккаунтом нужна сеть.</p></ReaderNotice>;
 if (!data) return <Empty>Загружаем место и закладки аккаунта…</Empty>;
 return <><h1>Продолжим историю.</h1><p className="description account-email">{props.session.user.email}</p>{requiresChoice && <ReaderPlaces local={describe(data.local)} remote={describe(data.remote)} localValid={localValid} remoteValid={remoteValid} savedChoice={!!data.savedChoice} conflict={!!data.savedChoice?.conflict} busy={busy} start={value => void start(value)} />}{error && <ReaderNotice icon="bookmark" title="Не удалось открыть место" detail={error} alert><button className="secondary" disabled={busy || query.isFetching} onClick={() => { starting.current = false; setError(''); setAttempt(value => value + 1); }}>Обновить места и попробовать снова</button></ReaderNotice>}{busy && <p className="description section" role="status">Подготавливаем чтение…</p>}<Link className="secondary section" to="/profile">В профиль</Link></>;
}
function ReaderContent({ content, bookId, title, author, excerpt, fixture, source = db, registerSave, session, saveAccountPosition, localOnly = false }: ReaderProps & { source?: LocalDatabase; registerSave: RegisterSave; session?: AccountSession; localOnly?: boolean; saveAccountPosition?: () => Promise<void> }) {
  const { goal, error: goalError, retry: retryGoal } = useDailyGoal(source);
  const { phrase: requestedPhrase } = useSearch({ strict: false });
  const { settings, act, notify } = useApp(); const navigate = useNavigate();
  const [chapter, setChapter] = useState<number | null>(null); const [panel, setPanel] = useState<'contents' | 'settings' | 'bookmarks' | 'time' | 'phrases' | 'phrase' | null>(null);
  const [picked, setPicked] = useState<TextPick | null>(null);
  const english = books.find(b => b.id === bookId)?.language === 'en';
  const choosePhrase = useCallback((pick: TextPick | null) => setPicked(pick), []);
  const [exitState, setExitState] = useState<{ error?: string; localSaved?: boolean; sessions?: ReadingSession[] } | null>(null);
  const exiting = useRef(false);
  const exitRequest = useRef(false);
  const [navigation, setNavigation] = useState(0);
  const [bookmarkActive, setBookmarkActive] = useState(false);
  const [protectedReading, setProtectedReading] = useState(false);
  const [protectionError, setProtectionError] = useState(false);
  const sessionFlush = useRef<() => Promise<void>>(async () => {});
  const coverageRecorder = useMemo(() => createCoverageRecorder(samples => saveReadingCoverage(content, samples, source)), [content, source]);
  const timeRecorder = useMemo(() => createReadingSessionRecorder(session => saveReadingSession(session, source)), [content, source]);
  const current = useRef<Position | null>(null); const requested = useRef<Position | null>(null);
  const ready = useRef(false); const flush = useRef<() => Promise<void>>(async () => {});
  const bookmarks = useLiveQuery(() => source.bookmarks.where('bookId').equals(bookId).filter(b => b.version === content.version).toArray(), [bookId, content.version, source], []);
  const bookmarkIds = useRef(new Set<string>());
  bookmarkIds.current = new Set(bookmarks.map(b => b.id));
  useEffect(() => { setBookmarkActive(!!current.current && bookmarkIds.current.has(bookmarkId(current.current!))); }, [bookmarks]);
  useEffect(() => {
    if (!protectedReading) return;
    let cancelled = false;
    void act(async () => {
      const saved = await loadPosition(bookId, content.version, source);
      const phrase = requestedPhrase ? await source.phrases.get(requestedPhrase) : undefined;
      if (cancelled) return;
      if (phrase && phraseMatchesContent(phrase, content)) { requested.current = { bookId, version: content.version, chapter: phrase.chapter, paragraph: phrase.paragraph, offset: 0, updatedAt: new Date().toISOString() }; setChapter(phrase.chapter); }
      else if (saved && saved.version === content.version) { requested.current = saved; setChapter(Math.max(0, Math.min(content.chapters.length - 1, saved.chapter))); }
      else { setChapter(0); if (saved) notify('Текст обновился. Прежнее место сохранено в истории; новое издание открыто с первой главы.'); }
      // Consume the jump so reloading later resumes the new reading position.
      if (requestedPhrase) await navigate({ to: source.scope === 'guest' ? '/read/$bookId' : '/account/read/$bookId', params: { bookId }, search: {}, replace: true });
      if (source.scope === 'guest') await setSettings({ currentBook: bookId });
    });
    return () => { cancelled = true; };
  }, [bookId, protectedReading]);
  useEffect(() => {
    if (chapter === null || !protectedReading) return;
    const screen = document.getElementById('screen')!;
    const first = content.chapters[chapter].paragraphs[0];
    const initial = requested.current ?? (current.current?.chapter === chapter ? current.current : null) ?? { bookId, version: content.version, chapter, paragraph: first.id, offset: 0, updatedAt: new Date().toISOString() };
    requested.current = null; ready.current = false; current.current = initial;
    setBookmarkActive(bookmarkIds.current.has(bookmarkId(initial)));
    let timer: ReturnType<typeof setTimeout>;
    let disposed = false;
    async function save() { if (current.current) await savePosition({ ...current.current }, source); }
    flush.current = save;
    const restore = async () => {
      await document.fonts.ready;
      if (disposed) return;
      requestAnimationFrame(() => {
        if (disposed) return;
        const element = document.getElementById(initial.paragraph);
        // Use the same visible boundary as capture, including the sticky header's
        // actual position within the phone frame, rather than only its height.
        screen.scrollTop = element ? screen.scrollTop + element.getBoundingClientRect().top + element.getBoundingClientRect().height * initial.offset - visibleTop() : 0;
        ready.current = true;
        void act(save);
      });
    };
    void restore();
    function visibleTop() {
      return Math.max(0, screen.getBoundingClientRect().top, screen.querySelector('.reader-head')?.getBoundingClientRect().bottom ?? 0) + 12;
    }
    function locate() {
      if (!ready.current) return;
      const top = visibleTop();
      const paragraphs = Array.from(screen.querySelectorAll<HTMLElement>('[data-paragraph]'));
      const el = paragraphs.find(p => p.getBoundingClientRect().bottom > top) ?? paragraphs.at(-1);
      if (!el) return;
      current.current = { bookId, version: content.version, chapter: chapter!, paragraph: el.id, offset: Math.max(0, Math.min(.999, (top - el.getBoundingClientRect().top) / el.getBoundingClientRect().height)), updatedAt: new Date().toISOString() };
      setBookmarkActive(bookmarkIds.current.has(bookmarkId(current.current!)));
      clearTimeout(timer); timer = setTimeout(() => void act(save), 200);
    }
    function hide() { if (document.hidden) { locate(); void act(save); } }
    screen.addEventListener('scroll', locate, { passive: true }); document.addEventListener('visibilitychange', hide);
    return () => { disposed = true; clearTimeout(timer); screen.removeEventListener('scroll', locate); document.removeEventListener('visibilitychange', hide); void act(save); };
  }, [chapter, navigation, bookId, protectedReading, settings.fontSize, settings.font, settings.lineHeight]);
  // Timed data stays outside the reader's React state: text does not rerender every second.
  useEffect(() => {
    if (chapter === null || !protectedReading || !goal) return;
    const clock = new ReadingClock(); let day = localDay(new Date(), goal.timeZone); let seconds = 0;
    let id = randomId(); let failed = false;
    const persist = () => {
      const row = { id, day, bookId, seconds, version: content.version };
      timeRecorder.record(row);
    };
    const report = () => { if (!failed) notify('Не удалось сохранить данные чтения. Проверь хранилище.'); failed = true; };
    const tick = (observe = true) => {
      const today = localDay(new Date(), goal.timeZone);
      if (today !== day) { persist(); id = randomId(); seconds = 0; day = today; clock.pause(); }
      const active = !document.hidden && document.hasFocus() && !panel && !exiting.current && ready.current;
      const elapsed = clock.tick(performance.now(), active);
      if (observe && active && elapsed > 0) coverageRecorder.observe(sampleVisibleText(document.getElementById('screen')!));
      const coverage = coverageRecorder.flush();
      const total = Math.round((seconds + elapsed) * 1000) / 1000;
      if (total > 86400) { seconds = 86400; persist(); id = randomId(); seconds = total - 86400; }
      else seconds = total;
      persist();
      return Promise.all([timeRecorder.flush(), coverage]).then(() => {});
    };
    // Cleanup can run after React has rendered a different chapter. Only the
    // periodic active-text tick may observe DOM; flushing never invents a view.
    const pause = () => { const saved = tick(false); clock.pause(); return saved; };
    sessionFlush.current = pause;
    const pauseAndReport = () => { void pause().catch(report); };
    const interval = setInterval(() => { void tick().catch(report); }, 1000);
    document.addEventListener('visibilitychange', pauseAndReport); window.addEventListener('blur', pauseAndReport);
    return () => { clearInterval(interval); pauseAndReport(); document.removeEventListener('visibilitychange', pauseAndReport); window.removeEventListener('blur', pauseAndReport); };
  }, [bookId, chapter, panel, protectedReading, coverageRecorder, timeRecorder, goal?.timeZone, !!goal]);
  async function flushReading() { await Promise.all([flush.current(), sessionFlush.current()]); }
  useEffect(() => { registerSave(flushReading); }, [registerSave]);
  useEffect(() => protectReading(flushReading, () => setProtectedReading(true), () => {
    setProtectionError(true);
    notify('Не удалось сохранить чтение. Обновление отложено; проверь хранилище.');
  }), [bookId]);
  if (!protectedReading) return <Empty>{protectionError ? 'Не удалось подготовить чтение. Проверь доступ к хранилищу и попробуй снова.' : 'Подготавливаем безопасное чтение…'}<Link className="secondary section" to="/catalog">В каталог</Link></Empty>;
  if (chapter === null) return <Empty>Восстанавливаем место чтения…</Empty>;
  async function changeChapter(value: number, position?: Position) {
    if (!await act(flushReading)) return;
    requested.current = position ?? { bookId, version: content.version, chapter: value, paragraph: content.chapters[value].paragraphs[0].id, offset: 0, updatedAt: new Date().toISOString() };
    // Every deliberate jump uses the same font-aware restoration, including
    // bookmarks and the contents entry for the already displayed chapter.
    setPicked(null); setPanel(null); setChapter(value); setNavigation(value => value + 1);
  }
  async function returnFromReader() {
    if (source.scope === 'guest') await navigate({ to: '/book/$bookId', params: { bookId } });
    else await navigate({ to: '/profile' });
  }
  async function leave() {
    if (exitRequest.current) return;
    exitRequest.current = true;
    exiting.current = true;
    setExitState({});
    let localSaved = false;
    try {
      await flushReading();
      localSaved = true;
      if (source.scope !== 'guest' && !localOnly) {
        if (!saveAccountPosition) throw new Error('Место аккаунта не удалось загрузить перед чтением. Сравни места в профиле.');
        await saveAccountPosition();
      }
      setExitState({ localSaved: true, sessions: timeRecorder.savedSessions() });
    } catch (error) {
      setExitState({ localSaved, error: error instanceof Error ? error.message : 'Не удалось сохранить место.' });
    } finally { exitRequest.current = false; }
  }
  function closeExit() {
    if (exitState?.sessions) { void returnFromReader(); return; }
    if (!exitState?.error) return;
    if (exitState.localSaved) void returnFromReader();
    else { exiting.current = false; setExitState(null); }
  }
  async function bookmark() {
    if (!current.current) return;
    const p = { ...current.current };
    if (await act(() => toggleBookmark(p, content.chapters[chapter!].title, source), 'Закладки сохранены на устройстве')) setBookmarkActive(!!await source.bookmarks.get(bookmarkId(p)));
  }
  const active = content.chapters[chapter];
  return <><ReceiveReaderCoverage store={source} content={content} session={session} /><header className="reader-head"><button className="circle" aria-label="Закрыть читалку" onClick={() => void leave()}><Icon name="back" /></button><div className="title"><b>{title}</b>{author}</div><button className="circle" aria-label="Настройки чтения" onClick={() => setPanel('settings')}>Aa</button><button className="circle" aria-label="Поставить или убрать закладку" aria-pressed={bookmarkActive} onClick={() => void bookmark()}><Icon name="bookmark" /></button>{picked && !panel && createPortal(<div className={styles.phraseAction}><button className="text-button" onClick={() => setPanel('phrase')}>Открыть «{picked.text}»</button><button className="circle" aria-label="Убрать выбранную фразу" onClick={() => { setPicked(null); window.getSelection()?.removeAllRanges(); }}><Icon name="close" /></button></div>, document.querySelector('.phone')!)}</header><div className={styles.tools}><button className="text-button" onClick={() => setPanel('contents')}><Icon name="list" />Оглавление</button><button className="text-button" onClick={() => setPanel('bookmarks')}>Закладки · {bookmarks.length}</button><button className="text-button" onClick={() => setPanel('time')}>Время чтения</button>{english && <button className="text-button" onClick={() => setPanel('phrases')}>Слова и фразы</button>}</div>{goalError && <p className="description" role="alert">Учёт времени недоступен: не удалось загрузить часовой пояс. <button className="text-button" onClick={retryGoal}>Повторить</button></p>}{content.sourceLicense && <SourceLicense {...content.sourceLicense} />}<article className={`reader-page ${styles.text}`} style={{ '--reader-size': `${settings.fontSize}px`, '--reader-leading': settings.lineHeight } as CSSProperties}><div className="chapter">{excerpt ? 'ОРИГИНАЛЬНЫЙ ФРАГМЕНТ' : fixture ? 'ТЕСТОВЫЙ ПОЛНЫЙ ТЕКСТ' : 'ПОЛНЫЙ ТЕКСТ'} · {chapter + 1} / {content.chapters.length}</div><h1>{active.title}</h1>{english ? <SelectableReaderText key={chapter} paragraphs={active.paragraphs} sans={settings.font === 'sans'} onPick={choosePhrase} /> : <div className={`reader-text ${settings.font === 'sans' ? 'sans' : ''}`}>{active.paragraphs.map(p => <p id={p.id} data-paragraph key={p.id}>{p.text}</p>)}</div>}</article><footer className="reader-footer"><div className="page-controls"><button className="circle" disabled={chapter === 0} aria-label="Предыдущая глава" onClick={() => void changeChapter(chapter - 1)}><Icon name="back" /></button><small>Глава {chapter + 1} из {content.chapters.length}</small><button className="circle" disabled={chapter === content.chapters.length - 1} aria-label="Следующая глава" onClick={() => void changeChapter(chapter + 1)}><Icon name="arrow" /></button></div>{chapter === content.chapters.length - 1 && <p className="reader-note">Конец {excerpt ? 'фрагмента' : 'текста'}. Переход сюда не отмечает книгу прочитанной.</p>}<button className="primary section" onClick={() => void leave()}>Сохранить и выйти<Icon name="check" /></button><p className="reader-note section">{source.scope === 'guest' ? 'Гостевое место сохранено на устройстве' : localOnly ? 'Без подключения · изменения сохранены на устройстве. Для обмена с аккаунтом подключись к сети.' : 'Место и закладки сохранены на устройстве. При выходе из читалки сохраняем их в аккаунте.'}</p></footer>{exitState && <Modal title={exitState.sessions ? "Время для себя." : "Сохранение чтения"} close={closeExit}>{exitState.sessions ? <><ReadingSummary store={source} sessions={exitState.sessions} localOnly={localOnly} /><button className="primary section" onClick={() => void returnFromReader()}>Готово<Icon name="check" /></button></> : exitState.error ? <ReaderSaveError localSaved={!!exitState.localSaved} error={exitState.error} retry={() => void leave()} leave={() => void returnFromReader()} /> : <p className="description" role="status">Сохраняем место и закладки…</p>}</Modal>}{panel && <Modal title={panel === 'phrases' ? 'Слова и фразы' : panel === 'phrase' ? 'Из твоей книги' : panel === 'contents' ? 'Оглавление' : panel === 'bookmarks' ? 'Твои закладки' : panel === 'time' ? 'Время за книгой' : 'Твоё пространство'} close={() => setPanel(null)}>{panel === 'phrase' && picked ? <ReaderPhraseCard key={JSON.stringify(picked)} pick={picked} store={source} bookId={bookId} version={content.version} chapter={chapter} /> : panel === 'phrases' ? <ReaderPhrases store={source} content={content} chapter={chapter} choose={pick => { setPicked(pick); setPanel('phrase'); }} open={phrase => void changeChapter(phrase.chapter, { bookId, version: content.version, chapter: phrase.chapter, paragraph: phrase.paragraph, offset: 0, updatedAt: new Date().toISOString() })} /> : panel === 'time' ? <><ReaderTime store={source} bookId={bookId} version={content.version} /><details className={styles.coverageHelp}><summary>Дневная цель · все книги</summary><DailyGoalCard store={source} /></details></> : panel === 'contents' ? <ReaderContents content={content} store={source} chapter={chapter} changeChapter={value => void changeChapter(value)} openParagraph={(value, paragraph, offset) => void changeChapter(value, { bookId, version: content.version, chapter: value, paragraph, offset, updatedAt: new Date().toISOString() })} /> : panel === 'bookmarks' ? <ReaderBookmarks content={content} bookmarks={bookmarks} open={b => void changeChapter(b.chapter, b)} remove={b => void act(() => deleteBookmark(b.id, source))} /> : <ReaderSettings />}</Modal>}</>;
}
