import { assetUrl } from '../lib/hosting';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { icons } from './icons';
export function Icon({ name }: { name: string }) { return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={icons[name] || icons.spark} /></svg>; }
export function Sculpture({ className = 'sculpture' }: { className?: string }) { return <img className={`${className} ink-sculpture`} src={assetUrl('/assets/sculpture.svg')} alt="" />; }
export function BrandMark({ className = '' }: { className?: string }) { return <img className={`brand-symbol ink-sculpture ${className}`} src={assetUrl('/assets/brand-mark.svg')} alt="" />; }
export function Cover({ id, title }: { id: number; title: string }) { return <img className="cover" src={assetUrl(`/assets/cover-${id}.${id >= 6 ? 'jpg' : 'svg'}`)} alt={`Обложка: ${title}`} />; }
export function Empty({ children }: { children: ReactNode }) { return <div className="empty">{children}</div>; }
export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => { dialog.current?.close(); previous?.focus({ preventScroll: true }); };
  }, []);
  return <dialog ref={dialog} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); close(); }} onClick={e => { if (e.target === dialog.current) close(); }}><div className="sheet"><div className="handle" /><div className="sheet-head"><h2 id={titleId}>{title}</h2><button className="circle" onClick={close} aria-label="Закрыть окно"><Icon name="close" /></button></div>{children}</div></dialog>;
}
