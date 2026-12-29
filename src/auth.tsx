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
  // On a phone the card starts at the top: a centred one ends up behind the keyboard.
  <div className="min-h-dvh bg-[#F6F7F9] flex items-start sm:items-center justify-center p-4">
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

export const RELATIONSHIPS = ['Mother', 'Father', 'Guardian'];

// Teachers and parents sign themselves up; an Admin approves each one before it works.
const SignUp: React.FC<{ parent: boolean; onBack: () => void }> = ({ parent, onBack }) => {
  const [relationship, setRelationship] = useState('');
  // The other parent on the same account, if there is one.
  const [second, setSecond] = useState<{ name: string; phone: string; relationship: string } | null>(null);
  const [children, setChildren] = useState(['']);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [sent, setSent] = useState(false);
  const { error, busy, submit } = useSubmit(async () => {
    if (password !== again) throw new Error('The passwords do not match.');
    await api('/api/auth/signup', 'POST', {
      name, username, password,
      ...(parent ? { role: 'Parent', relationship, admissionNumbers: children, secondParent: second } : { role: 'Teacher' }),
    });
    setSent(true);
  });
  if (sent) {
    return (
      <Card title="Request sent">
        <p className="text-sm text-slate-600">
          {parent ? 'The school will check that these are your children, then approve it. After that, each parent signs in with their own phone number and the same password.' : 'An Admin has to approve it before you can sign in.'} If {parent ? 'either phone number already has' : 'you already have'} an account, nothing has changed.
        </p>
        <Button className="w-full" onClick={onBack}>Back to sign in</Button>
      </Card>
    );
  }
  return (
    <Card title={parent ? 'Parent sign-up' : 'Teacher sign-up'}>
      <form onSubmit={submit} className="space-y-4">
        {parent && <p className="text-sm text-slate-600">One account for the whole family. Both parents use it, each with their own phone number and the same password.</p>}
        <Field label="Full name">
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={100} required autoFocus className={inputClass} />
        </Field>
        <Field label={parent ? 'Phone number' : 'Email or phone number'} hint="Use the one the school has for you.">
          <input type={parent ? 'tel' : 'text'} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required className={inputClass} />
        </Field>
        {parent && (
          <>
            <Field label="You are their">
              <select value={relationship} onChange={(e) => setRelationship(e.target.value)} required className={inputClass}>
                <option value="">Select…</option>
                {RELATIONSHIPS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </Field>
            {second ? (
              <fieldset className="space-y-4 border-t border-slate-200 pt-4">
                <legend className="sr-only">Other parent</legend>
                <Field label="Other parent's full name">
                  <input value={second.name} onChange={(e) => setSecond({ ...second, name: e.target.value })} maxLength={100} required autoComplete="off" className={inputClass} />
                </Field>
                <Field label="Other parent's phone number">
                  <input type="tel" value={second.phone} onChange={(e) => setSecond({ ...second, phone: e.target.value })} required autoComplete="off" className={inputClass} />
                </Field>
                <Field label="Other parent is their">
                  <select value={second.relationship} onChange={(e) => setSecond({ ...second, relationship: e.target.value })} required className={inputClass}>
                    <option value="">Select…</option>
                    {RELATIONSHIPS.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </Field>
                <button type="button" onClick={() => setSecond(null)} className={linkClass}>Remove the other parent</button>
              </fieldset>
            ) : (
              <button type="button" onClick={() => setSecond({ name: '', phone: '', relationship: '' })} className={linkClass}>Add the other parent</button>
            )}
            {children.map((value, i) => (
              <Field
                key={i}
                label={children.length > 1 ? `Admission number of child ${i + 1}` : "Child's admission number"}
                hint={i === 0 ? 'On the admission letter, such as MR-2026-001.' : undefined}
              >
                <input
                  value={value}
                  onChange={(e) => setChildren(children.map((c, n) => (n === i ? e.target.value : c)))}
                  required={i === 0}
                  maxLength={40}
                  autoComplete="off"
                  className={inputClass}
                />
              </Field>
            ))}
            {children.length < 10 && (
              <button type="button" onClick={() => setChildren([...children, ''])} className={linkClass}>Add another child</button>
            )}
          </>
        )}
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

const SignIn: React.FC<{ onDone: (account: Account) => void; onSignUp: (as: 'parent' | 'teacher') => void }> = ({ onDone, onSignUp }) => {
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
        <div>
          <button type="button" onClick={() => onSignUp('parent')} className={linkClass}>New parent? Sign up</button>
          <button type="button" onClick={() => onSignUp('teacher')} className={linkClass}>New teacher? Sign up</button>
        </div>
      </form>
    </Card>
  );
};

export const PasswordForm: React.FC<{ onDone: () => void; onCancel: () => void; cancelLabel: string; shared?: boolean }> = ({ onDone, onCancel, cancelLabel, shared }) => {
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
      <Field label="New password" hint={shared ? 'At least 8 characters. Both parents use this password, so tell the other one.' : 'At least 8 characters.'}>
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
  const [signingUp, setSigningUp] = useState<'parent' | 'teacher' | null>(null);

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
    if (signingUp) return <SignUp parent={signingUp === 'parent'} onBack={() => setSigningUp(null)} />;
    return <SignIn onDone={setAccount} onSignUp={setSigningUp} />;
  }
  if (account.mustChangePassword) {
    return (
      <Card title="Choose your own password">
        <p className="text-sm text-slate-600">The password you were given is temporary. It is the current password below.</p>
        <PasswordForm shared={account?.role === 'Parent'} onDone={() => void check()} onCancel={() => void signOut()} cancelLabel="Sign out" />
      </Card>
    );
  }
  return <AuthContext.Provider value={{ account, signOut }}>{children}</AuthContext.Provider>;
};
