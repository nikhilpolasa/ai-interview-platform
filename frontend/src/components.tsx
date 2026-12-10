import { type ReactNode, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

export function Mark() { return <span className="mark" aria-hidden="true"><i/><i/><i/></span>; }
export function Icon({ name }: { name: 'arrow'|'grid'|'chat'|'clock'|'check'|'plus'|'progress'|'document'|'collapse'|'expand'|'menu'|'close' }) {
  const paths = { progress: 'M4 19h16M6 15l4-4 4 2 5-7', document: 'M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6', collapse: 'M9 5l-7 7 7 7M14 5v14', expand: 'M10 5l7 7-7 7M20 5v14', menu: 'M4 6h16M4 12h16M4 18h16', close: 'M6 6l12 12M18 6L6 18', arrow: 'M5 12h14m-6-6 6 6-6 6', grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', chat: 'M4 4h16v12H9l-5 4V4z', clock: 'M12 8v4l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0', check: 'm5 12 4 4L19 6', plus: 'M12 5v14M5 12h14' };
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}
export function Alert({ children, retry }: { children: ReactNode; retry?: () => void }) { return <div className="alert" role="alert"><span>{children}</span>{retry && <button type="button" className="text-button" onClick={retry}>Try again</button>}</div>; }
export function Status({ children }: { children: ReactNode }) { return <p className="live-status" role="status" aria-live="polite">{children}</p>; }
export function PageTitle({ eyebrow, title, children }: { eyebrow?: string; title: string; children?: ReactNode }) {
  return <header className="page-title">{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h1 tabIndex={-1} data-page-title>{title}</h1>{children && <p className="muted">{children}</p>}</header>;
}
export function NavigationFocus() {
  const location = useLocation();
  useEffect(() => {
    const previous = document.activeElement;
    const timer = setTimeout(() => {
      if (document.activeElement !== document.body && document.activeElement !== previous) return;
      const anchor = location.hash ? document.getElementById(location.hash.slice(1)) : null;
      (anchor ?? document.querySelector<HTMLElement>('[data-page-title]'))?.focus();
    }, 50);
    return () => clearTimeout(timer);
  }, [location.pathname, location.hash]);
  return null;
}
export function Empty({ title, children }: { title: string; children: ReactNode }) { return <div className="empty"><span className="empty-icon"><Icon name="chat"/></span><h2>{title}</h2><p className="muted">{children}</p></div>; }
export const statusLabel = (status: string) => ({ PENDING: 'Draft', PREPARING: 'Preparing', READY: 'Ready', IN_PROGRESS: 'In progress', PAUSED: 'Paused', COMPLETED: 'Completed', ABORTED: 'Cancelled' }[status] ?? status);
export function Badge({ status }: { status: string }) { return <span className={`badge ${status === 'COMPLETED' || status === 'READY' ? 'positive' : ''}`}><span className="dot"/>{statusLabel(status)}</span>; }
export function Confirmation({ title, detail, confirm, close, label }: { title: string; detail: string; confirm: () => void; close: () => void; label: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const target = document.activeElement as HTMLElement; dialog.current?.showModal(); return () => { dialog.current?.close(); target?.focus(); }; }, []);
  return <dialog ref={dialog} onCancel={e => { e.preventDefault(); close(); }} aria-labelledby="confirmation-title"><h2 id="confirmation-title">{title}</h2><p className="muted">{detail}</p><div className="actions"><button type="button" onClick={close} autoFocus>Keep practicing</button><button type="button" className="button" onClick={confirm}>{label}</button></div></dialog>;
}
