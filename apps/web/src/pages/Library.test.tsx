import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';

const state = vi.hoisted(() => ({
 account: { session: null, localAccount: null, checking: false, error: null } as Record<string, unknown>,
 snapshot: undefined as unknown,
 bookId: 'room-for-stories',
 currentBook: 'room-for-stories' as string | undefined,
}));
vi.mock('../lib/auth', () => ({ useAccount: () => state.account }));
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: vi.fn(() => state.snapshot) }));
vi.mock('../lib/context', () => ({ useApp: () => ({ settings: { currentBook: state.currentBook }, act: vi.fn() }) }));
vi.mock('../components/TodayPlan', () => ({ TodayPlan: ({ store }: { store: { scope: string } }) => <div data-plan-scope={store.scope} /> }));
vi.mock('../components/DailyGoal', () => ({ DailyGoalCard: ({ store }: { store: { scope: string } }) => <div data-goal-scope={store.scope} /> }));
vi.mock('@tanstack/react-router', () => ({
 useParams: () => ({ bookId: state.bookId }),
 Link: ({ to, params, children, ...props }: { to: string; params?: { bookId: string }; children?: ReactNode }) => <a {...props} href={to.replace('$bookId', params?.bookId ?? '')}>{children}</a>,
}));
import { BookDetail, Home, Catalog, books } from './Library';
const owner = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const position = { version: books.find(book => book.id === 'room-for-stories')!.version, chapter: 3 };
function snapshot(scope: string, bookId = 'room-for-stories') { return { scope, bookId, position }; }
const initialBookCount = books.length;
beforeEach(() => { state.account = { session: null, localAccount: null, checking: false, error: null }; state.snapshot = undefined; state.bookId = 'room-for-stories'; state.currentBook = 'room-for-stories'; });
afterEach(() => { books.splice(initialBookCount); });
it('starts new readers with an English original and keeps Russian books out of discovery', () => {
 state.currentBook = undefined;
 const home = renderToStaticMarkup(<Home />);
 expect(home).toContain('href="/read/pg-1342"');
 expect(home).not.toContain('href="/book/what-men-live-by"');
 state.snapshot = [];
 const catalog = renderToStaticMarkup(<Catalog />);
 expect(catalog).toContain('href="/book/pg-1661"');
 expect(catalog).not.toContain('href="/book/what-men-live-by"');
});
it('continues an existing Russian book instead of discarding the saved choice', () => {
 state.currentBook = 'what-men-live-by';
 state.snapshot = { scope: 'guest', bookId: state.currentBook, position: { version: '1', chapter: 1 } };
 expect(renderToStaticMarkup(<Home />)).toContain('href="/read/what-men-live-by"');
});
it('keeps guest continuation and guest goal when signed out', () => {
 state.snapshot = snapshot('guest');
 expect(renderToStaticMarkup(<BookDetail />)).toContain('href="/read/room-for-stories"');
 expect(renderToStaticMarkup(<BookDetail />)).toContain('Гостевое место на устройстве');
 expect(renderToStaticMarkup(<Home />)).toContain('data-goal-scope="guest"');
});
it('routes signed-in book and home actions to the account and uses its daily goal', () => {
 state.account.session = { user: { id: owner } }; state.snapshot = snapshot(`account:${owner}`);
 const detail = renderToStaticMarkup(<BookDetail />); const home = renderToStaticMarkup(<Home />);
 for (const markup of [detail, home]) { expect(markup).toContain('href="/account/read/room-for-stories"'); expect(markup).not.toContain('href="/read/room-for-stories"'); }
 expect(detail).toContain('Место аккаунта на устройстве'); expect(detail).not.toContain('Гостевое место');
 expect(home).toContain(`data-goal-scope="account:${owner}"`);
});
it('does not display retained guest, other-account or other-book positions', () => {
 state.account.session = { user: { id: owner } };
 for (const stale of [snapshot('guest'), snapshot(`account:${other}`), snapshot(`account:${owner}`, 'other-book')]) {
  state.snapshot = stale;
  expect(renderToStaticMarkup(<BookDetail />)).not.toContain('book-resume');
  expect(renderToStaticMarkup(<Home />)).not.toContain('сохранённая глава');
 }
});
it('does not offer a guest route or expose a position while checking authentication', () => {
 state.account.checking = true; state.snapshot = snapshot('guest');
 const markup = renderToStaticMarkup(<Home />);
 expect(markup).toContain('Проверяем вход'); expect(markup).not.toContain('/read/room-for-stories'); expect(markup).not.toContain('data-goal-scope');
});
it('asks to check the profile after an unresolved authentication error', () => {
 state.account.error = new Error('Unavailable');
 const markup = renderToStaticMarkup(<BookDetail />);
 expect(markup).toContain('Проверить вход'); expect(markup).not.toContain('/read/room-for-stories');
});
it('opens the separately authorized local account through the account reader gate', () => {
 state.account.error = new TypeError('Failed to fetch'); state.account.localAccount = { id: owner };
 expect(renderToStaticMarkup(<BookDetail />)).toContain('href="/account/read/room-for-stories"');
});
it('links language editions by their own IDs without carrying over another edition position', () => {
 const base = books.find(book => book.kind === 'full')!;
 books.push({ ...base, id: 'test-ru', workId: 'test-work', language: 'ru', originalLanguage: 'en' },
  { ...base, id: 'test-en', workId: 'test-work', language: 'en', originalLanguage: 'en' });
 state.bookId = 'test-en'; state.snapshot = snapshot('guest', 'test-ru');
 const markup = renderToStaticMarkup(<BookDetail />);
 expect(markup).toContain('aria-label="Язык книги"');
 expect(markup).toContain('href="/book/test-ru"');
 expect(markup).toContain('href="/book/test-en"');
 expect(markup).toContain('href="/read/test-en"');
 expect(markup).toContain('Английский · оригинал');
 expect(markup).not.toContain('Гостевое место на устройстве');
});

it('only displays reading levels from the current owner, never a retained guest or other account result', async () => {
 const { ReadingRecommendations } = await import('../components/ReadingRecommendations');
 const { questions } = await import('../lib/reading-placement');
 const profile = { id:'reading',version:'reading-v2',level:'B2',answers:questions.map(q=>q.correct),score:24,band:'independent',completedAt:'2026-12-04T10:00:00Z',genre:'',format:'any' };
 state.account.session = {user:{id:owner}};
 for(const scope of ['guest',`account:${other}`]) {
  state.snapshot={scope,profile};
  expect(renderToStaticMarkup(<ReadingRecommendations books={books}/>)).not.toContain('B2 · чтение, предварительно');
 }
 state.snapshot={scope:`account:${owner}`,profile};
 expect(renderToStaticMarkup(<ReadingRecommendations books={books}/>)).toContain('B2 · чтение, предварительно');
 state.account.checking=true;
 expect(renderToStaticMarkup(<ReadingRecommendations books={books}/>)).not.toContain('B2 · чтение, предварительно');
});
it('starts an account without a position on a recommended book rather than the guest choice', async()=>{
 const {questions}=await import('../lib/reading-placement');
 state.account.session={user:{id:owner}};
 state.snapshot={scope:`account:${owner}`,profile:{id:'reading',version:'reading-v2',level:'B2',answers:questions.map(q=>q.correct),score:24,band:'independent',completedAt:'2026-12-04T10:00:00Z',genre:'',format:'any'}};
 expect(renderToStaticMarkup(<Home/>)).toContain('href="/account/read/pg-1661"');
});
