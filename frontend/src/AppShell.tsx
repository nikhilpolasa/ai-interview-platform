import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './auth';
import { errorMessage } from './api';
import { Alert, Icon, Mark, PageTitle } from './components';

const destinations = [
  { path: '/dashboard', label: 'Overview', icon: 'grid' },
  { path: '/my-interviews', label: 'My Interviews', icon: 'clock' },
  { path: '/progress', label: 'Progress', icon: 'progress' },
  { path: '/preparation', label: 'Resume & JD', icon: 'document' },
] as const;

function Navigation({ compact, report, close }: { compact?: boolean; report: boolean; close?: () => void }) {
  const [dismissedTooltip, setDismissedTooltip] = useState<string>();
  return <nav aria-label="Main navigation">
    {destinations.map(({ path, label, icon }) => <div className="nav-item" key={path}
      onFocus={() => setDismissedTooltip(undefined)} onPointerEnter={() => setDismissedTooltip(undefined)}
      onKeyDown={event => { if (compact && event.key === 'Escape') setDismissedTooltip(path); }}>
      {report && path === '/my-interviews'
        ? <Link to={path} onClick={close} aria-current="location" aria-label={compact ? label : undefined}>
          <Icon name={icon}/>{!compact && <span>{label}</span>}
        </Link>
        : <NavLink to={path} onClick={close} aria-label={compact ? label : undefined}>
        <Icon name={icon}/>{!compact && <span>{label}</span>}
        </NavLink>}
      {compact && dismissedTooltip !== path && <span className="nav-tooltip" aria-hidden="true">{label}</span>}
    </div>)}
  </nav>;
}

function AccountDetails() {
  const { user } = useAuth();
  return <div className="account-identity"><strong>{user?.name || 'Your account'}</strong><span>{user?.email}</span></div>;
}

export function AccountPage() {
  return <><PageTitle title="Account"/><section className="panel account-details" aria-label="Profile details"><AccountDetails/></section></>;
}

function AccountControl() {
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const profile = useRef<HTMLAnchorElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    profile.current?.focus();
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    };
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', escape);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('keydown', escape);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);
  return <div className="account-control" ref={root}>
    <button type="button" ref={trigger} aria-label="Account menu" aria-expanded={open} aria-controls={id}
      className="account-trigger" onClick={() => setOpen(value => !value)}>
      <span className="avatar" aria-hidden="true">{(auth.user?.name || auth.user?.email || 'A').slice(0, 1).toUpperCase()}</span>
    </button>
    <div id={id} className="account-popover" hidden={!open}>
      <AccountDetails/>
      <Link to="/account" ref={profile} onClick={() => setOpen(false)}>Account</Link>
      <button type="button" disabled={busy} onClick={async () => {
        setBusy(true);
        setError('');
        try { await auth.logout(); }
        catch (failure) { setError(errorMessage(failure)); }
        finally { setBusy(false); }
      }}>{busy ? 'Signing out…' : 'Sign out'}</button>
      {error && <Alert>{error}</Alert>}
    </div>
  </div>;
}

const sidebarKey = 'aperture.ui.sidebar';
const widthQuery = '(min-width: 1200px)';

function ApplicationShell({ children, report }: { children: ReactNode; report: boolean }) {
  const { pathname, key } = useLocation();
  const [preference, setPreference] = useState(() => {
    try { return localStorage.getItem(sidebarKey); } catch { return null; }
  });
  const [wide, setWide] = useState(() => window.matchMedia?.(widthQuery).matches ?? true);
  const expanded = preference ? preference === 'expanded' : wide;
  const drawer = useRef<HTMLDialogElement>(null);
  const drawerTrigger = useRef<HTMLButtonElement>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const closeDrawer = () => { if (drawer.current?.open) drawer.current.close(); };
  useEffect(() => {
    const media = window.matchMedia?.(widthQuery);
    const mobile = window.matchMedia?.('(max-width: 767px)');
    const resize = () => setWide(media?.matches ?? true);
    const hideDesktopDrawer = () => { if (!mobile?.matches) closeDrawer(); };
    media?.addEventListener('change', resize);
    mobile?.addEventListener('change', hideDesktopDrawer);
    return () => {
      media?.removeEventListener('change', resize);
      mobile?.removeEventListener('change', hideDesktopDrawer);
    };
  }, []);
  useEffect(closeDrawer, [key]);
  const configuring = pathname === '/practice/new';
  const title = report ? 'Interview report' : configuring ? 'Interview setup' :
    pathname === '/account' ? 'Account' : destinations.find(({path}) => pathname === path || pathname.startsWith(path + '/'))?.label ?? 'Overview';
  return <div className="candidate-shell" data-expanded={expanded}>
    <a className="skip-link" href="#main">Skip to content</a>
    <aside className="candidate-sidebar">
      <div className="sidebar-heading">
        <Link className="shell-brand" to="/dashboard" aria-label="Aperture overview"><Mark/>{expanded && <span>aperture</span>}</Link>
        <button className="shell-icon" type="button" aria-label={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
          aria-expanded={expanded} aria-controls="sidebar-links" onClick={() => {
            const next = expanded ? 'collapsed' : 'expanded';
            setPreference(next);
            try { localStorage.setItem(sidebarKey, next); } catch { /* Storage may be disabled. */ }
          }}><Icon name={expanded ? 'collapse' : 'expand'}/></button>
      </div>
      <div id="sidebar-links"><Navigation compact={!expanded} report={report}/></div>
    </aside>
    <div className="candidate-workspace">
      <header className="candidate-header">
        <button className="shell-icon drawer-trigger" type="button" aria-label="Open navigation" aria-haspopup="dialog"
          aria-controls="navigation-drawer" aria-expanded={drawerOpen} ref={drawerTrigger} onClick={() => {
            drawer.current?.showModal();
            setDrawerOpen(true);
          }}><Icon name="menu"/></button>
        <span className="candidate-page">{title}</span>
        {!configuring && <Link to="/practice/new" className="button header-start">Start Interview</Link>}
        <AccountControl key={key}/>
      </header>
      <main id="main" className="main-content" tabIndex={-1}>{children}</main>
      <footer className="app-footer"><span>Aperture</span><span>Your saved work stays with your account.</span></footer>
    </div>
    <dialog id="navigation-drawer" className="candidate-drawer" aria-label="Navigation" ref={drawer}
      onClick={event => { if (event.target === event.currentTarget) closeDrawer(); }}
      onClose={() => { setDrawerOpen(false); drawerTrigger.current?.focus(); }}>
      <div className="drawer-content">
        <div className="sidebar-heading"><span className="shell-brand"><Mark/>aperture</span>
          <button type="button" className="shell-icon" aria-label="Close navigation" autoFocus onClick={closeDrawer}><Icon name="close"/></button></div>
        <Navigation report={report} close={closeDrawer}/>
      </div>
    </dialog>
  </div>;
}

export function Shell({ children = <Outlet/>, interviewReport = false }: { children?: ReactNode; interviewReport?: boolean }) {
  const location = useLocation();
  if (!interviewReport && location.pathname.startsWith('/interview/')) {
    return <div className="interview-shell"><a className="skip-link" href="#main">Skip to content</a>
      <main id="main" className="interview-main" tabIndex={-1}>{children}</main>
    </div>;
  }
  return <ApplicationShell report={interviewReport}>{children}</ApplicationShell>;
}
