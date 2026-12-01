import { Component, Suspense, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Link, Outlet, useRouterState } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { applyAppUpdate, getOfflineState, startOfflineShell, subscribeOffline } from './lib/pwa';
import { db, defaults, setSettings } from './lib/db';
import { AppContext } from './lib/context';
import { AutomaticReadingCoverage } from './components/AutomaticReadingCoverage';
import { AutomaticReadingTime } from './components/AutomaticReadingTime';
import { BrandMark, Icon } from './components/ui';
import { OpeningScreen, RecoveryScreen } from './components/AppState';
import { NetworkNotice, UpdateNotice } from './components/AppNotices';
import { reconcileDownloads, type Book } from './lib/books';
import catalog from './data/catalog.json';
const nav = [['/app', 'Главная', 'home'], ['/catalog', 'Каталог', 'books'], ['/profile', 'Профиль', 'profile']] as const;
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <RecoveryScreen storage /> : this.props.children; }
}
export function App() {
  const stored = useLiveQuery(() => db.settings.get('local'));
  const settings = { ...defaults, ...stored };
  const path = useRouterState({ select: s => s.location.pathname });
  const reading = path.startsWith('/read/') || path.startsWith('/account/read/');
  const [message, notify] = useState('');
  const [online, setOnline] = useState(navigator.onLine);
  const offline = useSyncExternalStore(subscribeOffline, getOfflineState);
  useEffect(startOfflineShell, []);
  useEffect(() => {
    document.documentElement.dataset.appShell = 'true';
    return () => { delete document.documentElement.dataset.appShell; };
  }, []);
  useEffect(() => { if (message) { const timer = setTimeout(() => notify(''), 5000); return () => clearTimeout(timer); } }, [message]);
  useEffect(() => {
    const change = () => setOnline(navigator.onLine);
    window.addEventListener('online', change); window.addEventListener('offline', change);
    reconcileDownloads(catalog as Book[]).catch(() => notify('Не удалось проверить загрузки. Проверь доступ к хранилищу.'));
    return () => { window.removeEventListener('online', change); window.removeEventListener('offline', change); };
  }, []);
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => { const dark = settings.theme === 'dark' || settings.theme === 'system' && media.matches; document.documentElement.dataset.theme = dark ? 'dark' : 'light'; document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#1c1c1e' : '#f2eee5'); };
    apply(); media.addEventListener('change', apply); return () => media.removeEventListener('change', apply);
  }, [settings.theme]);
  async function act(task: () => Promise<unknown>, success?: string) {
    try { await task(); if (success) notify(success); return true; }
    catch (error) { notify(error instanceof Error ? error.message : 'Не удалось сохранить. Попробуй ещё раз.'); return false; }
  }
  const links = <>{nav.map(([to, title, icon]) => <Link key={to} to={to} activeOptions={{ exact: true }} activeProps={{ className: 'active', 'aria-current': 'page' }} aria-label={title} title={title}><Icon name={icon} /><span>{title}</span></Link>)}</>;
  return <AppContext.Provider value={{ settings, notify, act }}><AutomaticReadingTime /><AutomaticReadingCoverage /><aside className="desktop"><Link to="/app" className="brand">lumyboo<BrandMark /></Link><h2>Английский.<br /><em>Через истории.</em></h2><p>Читай книги в оригинале.<br />Каждый день понемногу.</p><nav className="desk-nav" aria-label="Основная навигация">{links}<Link to="/onboarding" aria-label="Знакомство" title="Знакомство"><Icon name="spark" /></Link></nav><p className="foot">КНИГИ НА АНГЛИЙСКОМ</p></aside><div className="stage"><div className="phone"><div className={`screen ${reading ? 'reading-screen' : ''}`} id="screen" key={path}><a className="skip-link" href="#content" onClick={event => { event.preventDefault(); document.getElementById('content')?.focus(); }}>К содержимому</a>{!reading && <header className="topbar"><Link className="brand" to="/app">lumyboo<BrandMark /></Link><div className="top-actions"><button className="circle" aria-label="Переключить тему" onClick={() => void act(() => setSettings({ theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' }))}><Icon name={document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon'} /></button><Link className="circle" to="/settings" aria-label="Настройки"><Icon name="settings" /></Link></div></header>}<NetworkNotice online={online} reading={reading} /><main id="content" tabIndex={-1}><Suspense fallback={<OpeningScreen />}><Outlet /></Suspense></main><UpdateNotice available={offline.updateAvailable} reading={reading} updating={offline.updating} onUpdate={async () => { await db.settings.get('local'); await applyAppUpdate(); }} /></div>{!reading && path !== '/onboarding' && <nav className="bottom-nav" aria-label="Нижнее меню">{links}</nav>}{message && <div key={message} className="toast" role="status"><Icon name="info" /><span>{message}</span><button className="circle" aria-label="Закрыть уведомление" onClick={() => notify('')}><Icon name="close" /></button></div>}</div></div><aside className="notes"><div className="number">{reading ? '03' : path === '/catalog' ? '02' : path === '/profile' ? '04' : '01'} / 04</div><p>Английский начинается с одной страницы.</p><div className="theme-switch">{(['light', 'dark', 'system'] as const).map((theme, i) => <button key={theme} className={settings.theme === theme ? 'selected' : ''} aria-label={['Тема Бумага', 'Тема Сумерки', 'Системная тема'][i]} aria-pressed={settings.theme === theme} onClick={() => void act(() => setSettings({ theme }))}><Icon name={['sun', 'moon', 'monitor'][i]} /></button>)}</div></aside></AppContext.Provider>;
}
