import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { api, ApiError, errorMessage, type User } from './api';
import { clearPrivateState, usePolling } from './state';
import { Alert, Mark, PageTitle, Status } from './components';

type Auth = { user: User | null; ready: boolean; error: string; expired: boolean; refresh: () => Promise<void>; setUser: (user: User) => void; logout: () => Promise<void> };
const Context = createContext<Auth | null>(null);
export const useAuth = () => useContext(Context)!;
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null); const [ready, setReady] = useState(false); const [error, setError] = useState(''); const [expired, setExpired] = useState(false); const userRef = useRef(user); userRef.current = user;
  const restoration = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => { restoration.current?.abort(); const controller = new AbortController(); restoration.current = controller; setError(''); try { const value = await api.me(controller.signal); if (!controller.signal.aborted) { setUser(value); setReady(true); setExpired(false); } } catch (error) { if (controller.signal.aborted) return; if (error instanceof ApiError && error.status === 401) { setUser(null); setReady(true); } else { setError(errorMessage(error)); setReady(true); } } }, []);
  useEffect(() => { void refresh(); const expire = () => { restoration.current?.abort(); if (userRef.current) setExpired(true); setUser(null); setReady(true); api.clear(); clearPrivateState(); }; window.addEventListener('aperture:expired', expire); return () => { restoration.current?.abort(); window.removeEventListener('aperture:expired', expire); }; }, [refresh]);
  return <Context.Provider value={{ user, ready, error, expired, refresh, setUser: value => { restoration.current?.abort(); setUser(value); setExpired(false); }, logout: async () => { restoration.current?.abort(); await api.logout(); clearPrivateState(); setUser(null); } }}>{children}</Context.Provider>;
}
export function Protected({ children }: { children: ReactNode }) {
  const auth = useAuth(); const location = useLocation();
  if (!auth.ready) return <div className="center-page"><Status>Restoring your session…</Status></div>;
  if (!auth.user) return <Navigate to="/login" state={{ from: location.pathname }} replace/>;
  if (auth.user.emailVerificationRequired && !auth.user.emailVerifiedAt) return <Verification/>;
  return children;
}
export function AuthPage({ mode }: { mode: 'login'|'register' }) {
  const auth = useAuth(); const navigate = useNavigate(); const location = useLocation();
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const busyRef = useRef(false);
  if (auth.ready && auth.user) return <Navigate to="/dashboard" replace/>;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busyRef.current) return; busyRef.current = true; setBusy(true); setError('');
    const values = new FormData(event.currentTarget);
    try { auth.setUser(await api.authenticate(mode, String(values.get('email')), String(values.get('password')), String(values.get('name') ?? ''))); const from = (location.state as { from?: string } | null)?.from; navigate(from?.startsWith('/interview/') ? from : '/dashboard', { replace: true }); }
    catch (error) { setError(errorMessage(error)); } finally { setBusy(false); busyRef.current = false; }
  }
  return <main className="auth-layout"><section className="auth-story"><Link to="/" className="brand"><Mark/>aperture<span>Interview practice</span></Link><div><p className="eyebrow">Interview preparation</p><h1>Practice for the conversation ahead.</h1><p>Choose your focus. Work through real questions. Review the reasoning behind your feedback.</p><div className="story-rule"/><p>Technical ? Behavioral ? Coding ? SQL</p></div><p className="small">Your resume is optional. Your practice is personal.</p></section><section className="auth-panel"><div className="auth-card"><p className="eyebrow">Your account</p><h2 data-page-title tabIndex={-1}>{mode === 'login' ? 'Welcome back.' : 'Create your account.'}</h2><p className="muted">{mode === 'login' ? 'Pick up where you left off.' : 'Choose a mode and start practicing after verifying your email.'}</p>{auth.expired && <Alert>Your session expired. Sign in to continue.</Alert>}{auth.error && <Alert retry={() => void auth.refresh()}>{auth.error}</Alert>}{error && <Alert>{error}</Alert>}<form onSubmit={submit}>{mode === 'register' && <label>Your name <span className="muted">(optional)</span><input name="name" autoComplete="name" maxLength={120}/></label>}<label>Email address<input name="email" type="email" autoComplete="email" required maxLength={254}/></label><label>Password<input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={12} maxLength={128} required aria-describedby={mode === 'register' ? 'password-help' : undefined}/></label>{mode === 'register' && <p className="field-help" id="password-help">Use 12–128 characters. A memorable passphrase works well.</p>}<button className="button full" disabled={busy || !auth.ready}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button></form><p className="auth-switch">{mode === 'login' ? 'New here? ' : 'Already have an account? '}<Link to={mode === 'login' ? '/register' : '/login'}>{mode === 'login' ? 'Create an account' : 'Sign in'}</Link></p><Link className="small muted" to="/recover">Forgot your password?</Link></div></section></main>;
}
export function Verification() {
  const auth = useAuth(); const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback((signal: AbortSignal) => api.delivery(signal), []); const delivery = usePolling(load, 5000);
  useEffect(() => { const timer = setInterval(() => void auth.refresh(), 5000); return () => clearInterval(timer); }, [auth.refresh]);
  return <main className="center-page"><div className="verification-card"><Mark/><PageTitle eyebrow="ONE SMALL STEP" title="Check your inbox.">Verify your email address before starting an interview.</PageTitle><p>We’ll send a link to <strong>{auth.user?.email}</strong>. Open it and confirm your email, then return here.</p><Status>{delivery.data?.delivery?.status === 'FAILED' ? 'Email delivery failed. You can request another message.' : delivery.data?.delivery?.status === 'SENT' ? 'The email service accepted your message. Check your inbox and spam folder.' : 'Your verification message is waiting to be delivered.'}</Status>{!!delivery.error && <Alert retry={delivery.refresh}>{errorMessage(delivery.error)}</Alert>}{message && <Status>{message}</Status>}<div className="actions"><button className="button" disabled={busy} onClick={async () => { setBusy(true); try { setMessage((await api.resend()).message); delivery.refresh(); } catch (error) { setMessage(errorMessage(error)); } finally { setBusy(false); } }}>Resend verification</button><button onClick={() => void auth.refresh()}>I’ve verified my email</button></div><button className="text-button" onClick={() => void auth.logout().catch(error => setMessage(errorMessage(error)))}>Sign out</button></div></main>;
}
export function Recovery() {
  const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  return <main className="center-page"><div className="verification-card"><PageTitle title="Let’s get you back in.">Request a password reset link.</PageTitle><form onSubmit={async event => { event.preventDefault(); const email = String(new FormData(event.currentTarget).get('email')); setBusy(true); try { setMessage((await api.recover(email)).message); } catch (error) { setMessage(errorMessage(error)); } finally { setBusy(false); } }}><label>Email address<input name="email" type="email" required autoComplete="email"/></label><button className="button" disabled={busy}>Request reset link</button></form>{message && <Status>{message}</Status>}<p className="muted small">Older accounts without credentials require independent identity review; ordinary password reset cannot claim them.</p><Link to="/login">Back to sign in</Link></div></main>;
}
