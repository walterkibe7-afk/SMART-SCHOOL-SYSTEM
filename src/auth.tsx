// Who is signed in. The server decides; this only shows the right screen.
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { UserRole } from './data/schoolData';
import { Button, Field, inputClass } from './components/ui';

export interface Account {
  username: string;
  name: string;
  role: UserRole;
  mustChangePassword: boolean;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// Fired when the server says the session has ended.
const SIGNED_OUT = 'signed-out';

export async function api<T = void>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => {
    throw new ApiError(0, 'The server cannot be reached.');
  });
  const data = response.status === 204 ? undefined : await response.json().catch(() => undefined);
  if (!response.ok) {
    if (response.status === 401 && path !== '/api/auth/login') window.dispatchEvent(new Event(SIGNED_OUT));
    throw new ApiError(response.status, data?.error ?? 'The server cannot be reached.');
  }
  return data as T;
}

interface Auth {
  account: Account;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<Auth | null>(null);

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth needs AuthGate');
  return auth;
}

const Card: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center p-4">
    <div className="w-full max-w-sm bg-white border border-slate-200 rounded-xl p-6 space-y-5">
      <div>
        <p className="text-[13px] font-medium text-slate-500">Mlimani Ridge School</p>
        <h1 className="text-xl font-semibold text-[#0C1C33]">{title}</h1>
      </div>
      {children}
    </div>
  </div>
);

function useSubmit(action: () => Promise<void>) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await action();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, submit };
}

const Problem: React.FC<{ text: string }> = ({ text }) =>
  text ? <p role="alert" className="text-sm font-medium text-[#B91C1C]">{text}</p> : null;

const linkClass = 'min-h-[40px] w-full text-sm font-medium text-[#0C1C33] underline underline-offset-2';

// Only teachers sign themselves up; an Admin approves each one before it works.
const SignUp: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [sent, setSent] = useState(false);
  const { error, busy, submit } = useSubmit(async () => {
    if (password !== again) throw new Error('The passwords do not match.');
    await api('/api/auth/signup', 'POST', { name, username, password });
    setSent(true);
  });
  if (sent) {
    return (
      <Card title="Request sent">
        <p className="text-sm text-slate-600">
          An Admin has to approve it before you can sign in. If you already have an account, nothing has changed.
        </p>
        <Button className="w-full" onClick={onBack}>Back to sign in</Button>
      </Card>
    );
  }
  return (
    <Card title="Teacher sign-up">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Full name">
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={100} required autoFocus className={inputClass} />
        </Field>
        <Field label="Email or phone number" hint="Use the one the school has for you.">
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required className={inputClass} />
        </Field>
        <Field label="Password" hint="At least 8 characters.">
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={8} maxLength={128} required className={inputClass} />
        </Field>
        <Field label="Password again">
          <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" required className={inputClass} />
        </Field>
        <Problem text={error} />
        <Button type="submit" disabled={busy} className="w-full">Send request</Button>
        <button type="button" onClick={onBack} className={linkClass}>Back to sign in</button>
      </form>
    </Card>
  );
};

const SignIn: React.FC<{ onDone: (account: Account) => void; onSignUp: () => void }> = ({ onDone, onSignUp }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const { error, busy, submit } = useSubmit(async () => {
    onDone(await api<Account>('/api/auth/login', 'POST', { username, password }));
  });
  return (
    <Card title="Sign in">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email or phone number">
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required autoFocus className={inputClass} />
        </Field>
        <Field label="Password" hint="Forgotten it? Ask the school office to reset it.">
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required className={inputClass} />
        </Field>
        <Problem text={error} />
        <Button type="submit" disabled={busy} className="w-full">Sign in</Button>
        <button type="button" onClick={onSignUp} className={linkClass}>New teacher? Sign up</button>
      </form>
    </Card>
  );
};

export const PasswordForm: React.FC<{ onDone: () => void; onCancel: () => void; cancelLabel: string }> = ({ onDone, onCancel, cancelLabel }) => {
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const [again, setAgain] = useState('');
  const { error, busy, submit } = useSubmit(async () => {
    if (newPassword !== again) throw new Error('The new passwords do not match.');
    await api('/api/auth/password', 'POST', { currentPassword, newPassword });
    onDone();
  });
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Current password">
        <input type="password" value={currentPassword} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required className={inputClass} />
      </Field>
      <Field label="New password" hint="At least 8 characters.">
        <input type="password" value={newPassword} onChange={(e) => setNew(e.target.value)} autoComplete="new-password" minLength={8} required className={inputClass} />
      </Field>
      <Field label="New password again">
        <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" required className={inputClass} />
      </Field>
      <Problem text={error} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onCancel}>{cancelLabel}</Button>
        <Button type="submit" disabled={busy}>Change password</Button>
      </div>
    </form>
  );
};

export const AuthGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [account, setAccount] = useState<Account | null>(null);
  const [status, setStatus] = useState<'checking' | 'ready' | 'unreachable'>('checking');
  const lastCheck = useRef(0);
  const [signingUp, setSigningUp] = useState(false);

  const check = useCallback(async () => {
    lastCheck.current = Date.now();
    try {
      setAccount(await api<Account>('/api/auth/me'));
      setStatus('ready');
    } catch (problem) {
      if (problem instanceof ApiError && problem.status === 401) {
        setAccount(null);
        setStatus('ready');
      } else {
        // A passing fault must not throw a signed-in person out.
        setStatus((s) => (s === 'checking' ? 'unreachable' : s));
      }
    }
  }, []);

  useEffect(() => {
    void check();
    const ended = () => setAccount(null);
    // Using the app keeps the session alive; coming back to it finds out if it ended.
    const used = () => {
      if (Date.now() - lastCheck.current > 5 * 60 * 1000) void check();
    };
    window.addEventListener(SIGNED_OUT, ended);
    window.addEventListener('focus', check);
    window.addEventListener('pointerdown', used);
    window.addEventListener('keydown', used);
    return () => {
      window.removeEventListener(SIGNED_OUT, ended);
      window.removeEventListener('focus', check);
      window.removeEventListener('pointerdown', used);
      window.removeEventListener('keydown', used);
    };
  }, [check]);

  const signOut = useCallback(async () => {
    await api('/api/auth/logout', 'POST').catch((problem) => {
      if (!(problem instanceof ApiError && problem.status === 401)) throw problem;
    });
    // A full reload, so nothing of this person's screens is left in memory.
    window.location.assign('/');
  }, []);

  if (status === 'checking') return <Card title="Loading…"><span /></Card>;
  if (status === 'unreachable') {
    return (
      <Card title="Cannot reach the server">
        <Button className="w-full" onClick={() => { setStatus('checking'); void check(); }}>Try again</Button>
      </Card>
    );
  }
  if (!account) {
    if (signingUp) return <SignUp onBack={() => setSigningUp(false)} />;
    return <SignIn onDone={setAccount} onSignUp={() => setSigningUp(true)} />;
  }
  if (account.mustChangePassword) {
    return (
      <Card title="Choose your own password">
        <p className="text-sm text-slate-600">The password you were given is temporary. It is the current password below.</p>
        <PasswordForm onDone={() => void check()} onCancel={() => void signOut()} cancelLabel="Sign out" />
      </Card>
    );
  }
  return <AuthContext.Provider value={{ account, signOut }}>{children}</AuthContext.Provider>;
};
