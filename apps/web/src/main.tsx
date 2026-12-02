import React, { lazy, Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import { createRootRoute, createRoute, createRouter, createHashHistory, RouterProvider, Outlet, Navigate, Link } from '@tanstack/react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App, ErrorBoundary } from './App';
import { MissingPage, OpeningScreen, RecoveryScreen } from './components/AppState';
import { Home, Catalog, BookDetail } from './pages/Library';
import './styles/prototype.css';
import './styles/app.css';
import './styles/reading-comfort.css';
import { startTelegram } from './lib/telegram';
import { applicationEntry, staticHost } from './lib/hosting';
const Landing = lazy(() => import('./pages/Landing').then(m => ({ default: m.Landing })));
const Demo = lazy(() => import('./pages/Demo').then(m => ({ default: m.Demo })));
const Login = lazy(() => import('./pages/Login').then(m => ({ default: m.Login })));
const ReadingLevel = lazy(() => import('./pages/ReadingLevel').then(m => ({ default: m.ReadingLevel })));
const Vocabulary = lazy(() => import('./pages/Vocabulary').then(m => ({ default: m.Vocabulary })));
const phraseSearch = (search: Record<string, unknown>): { phrase?: string } => ({ phrase: typeof search.phrase === 'string' ? search.phrase : undefined });
const Downloads = lazy(() => import('./pages/Downloads').then(m => ({ default: m.Downloads })));
const Profile = lazy(() => import('./pages/Personal').then(m => ({ default: m.Profile })));
const Together = lazy(() => import('./pages/Personal').then(m => ({ default: m.Together })));
const Onboarding = lazy(() => import('./pages/Personal').then(m => ({ default: m.Onboarding })));
const SettingsPage = lazy(() => import('./pages/Personal').then(m => ({ default: m.SettingsPage })));
const Reader = lazy(() => import('./pages/Reader').then(m => ({ default: m.Reader })));
const AccountReader = lazy(() => import('./pages/Reader').then(m => ({ default: m.AccountReader })));
function Root() {
  return <Suspense fallback={<OpeningScreen />}><Outlet /></Suspense>;
}
function Welcome() {
  const installed = matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone;
  const applicationLink = new URLSearchParams(location.search).get('app') === '1';
  return installed || applicationLink ? <Navigate to={applicationEntry()} replace /> : <Landing />;
}
function PreviewAccess() {
  return <><p className="greeting">Чтение без регистрации</p><div className="headline"><h1>Английский.<br /><em>Через истории.</em></h1></div><p className="description">В этой демоверсии доступны книги, личная полка, дневная цель и чтение с сохранением места на устройстве. Вход в аккаунт в этой версии пока недоступен.</p><Link className="primary" to="/catalog">Выбрать книгу</Link><Link className="secondary section" to="/settings">Настроить чтение</Link></>;
}
const root = createRootRoute({ component: Root, errorComponent: RecoveryScreen, notFoundComponent: MissingPage });
// Tie the provider to the matched app layout, not the next location: during
// navigation the outgoing Outlet may still be rendering its previous page.
const application = createRoute({ getParentRoute: () => root, id: 'application', component: App });
const publicRoutes = [
  createRoute({ getParentRoute: () => root, path: '/', component: Welcome }),
  createRoute({ getParentRoute: () => root, path: '/demo', component: Demo }),
];
const routes = [
  createRoute({ getParentRoute: () => application, path: '/account/read/$bookId', validateSearch: phraseSearch, component: () => staticHost ? <PreviewAccess /> : <Suspense fallback={<OpeningScreen reader />}><AccountReader /></Suspense> }),
  createRoute({ getParentRoute: () => application, path: '/login', component: () => staticHost ? <PreviewAccess /> : <Login /> }),
  createRoute({ getParentRoute: () => application, path: '/downloads', component: Downloads }),
  createRoute({ getParentRoute: () => application, path: '/reading-level', component: ReadingLevel }),
  createRoute({ getParentRoute: () => application, path: '/vocabulary', component: Vocabulary }),
  createRoute({ getParentRoute: () => application, path: '/app', component: Home }),
  createRoute({ getParentRoute: () => application, path: '/catalog', component: Catalog }),
  createRoute({ getParentRoute: () => application, path: '/book/$bookId', component: BookDetail }),
  createRoute({ getParentRoute: () => application, path: '/read/$bookId', validateSearch: phraseSearch, component: () => <Suspense fallback={<OpeningScreen reader />}><Reader /></Suspense> }),
  createRoute({ getParentRoute: () => application, path: '/profile', component: Profile }),
  createRoute({ getParentRoute: () => application, path: '/together', component: () => staticHost ? <PreviewAccess /> : <Together /> }),
  createRoute({ getParentRoute: () => application, path: '/onboarding', component: Onboarding }),
  createRoute({ getParentRoute: () => application, path: '/settings', component: SettingsPage }),
];
await startTelegram();
const router = createRouter({ routeTree: root.addChildren([...publicRoutes, application.addChildren(routes)]), ...(staticHost ? { history: createHashHistory() } : {}) });
declare module '@tanstack/react-router' { interface Register { router: typeof router } }
const queryClient = new QueryClient();
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><ErrorBoundary><QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider></ErrorBoundary></React.StrictMode>);
