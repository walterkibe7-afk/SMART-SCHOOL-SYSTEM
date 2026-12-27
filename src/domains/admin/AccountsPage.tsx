import React, { useCallback, useEffect, useState } from 'react';
import { api, useAuth } from '../../auth';
import { ALL_ROLES, UserRole } from '../../data/schoolData';
import { Button, Field, Modal, StatusLabel, inputClass } from '../../components/ui';

interface Row {
  id: string;
  username: string;
  name: string;
  role: UserRole;
  mustChangePassword: boolean;
  disabled: boolean;
  awaitingApproval: boolean;
  teacherRecord: string | null;
}

// Admins are made only by the command on the server.
const GRANTABLE = ALL_ROLES.filter((r) => r !== 'Admin');

export const AccountsPage: React.FC = () => {
  const { account } = useAuth();
  const [users, setUsers] = useState<Row[]>([]);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<UserRole>('Teacher');
  const [formError, setFormError] = useState('');
  // Shown once: the server keeps only a hash of it.
  const [issued, setIssued] = useState<{ who: string; password: string } | null>(null);

  const message = (problem: unknown) => (problem instanceof Error ? problem.message : String(problem));

  const load = useCallback(async () => {
    try {
      setUsers((await api<{ users: Row[] }>('/api/users')).users);
    } catch (problem) {
      setError(message(problem));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    try {
      const res = await api<{ temporaryPassword: string }>('/api/users', 'POST', { name, username, role });
      setIssued({ who: name.trim(), password: res.temporaryPassword });
      setAdding(false);
      setName('');
      setUsername('');
      await load();
    } catch (problem) {
      setFormError(message(problem));
    }
  };

  const change = async (user: Row, patch: { role?: UserRole; disabled?: boolean; resetPassword?: boolean; approve?: boolean }) => {
    setError('');
    try {
      const res = await api<{ temporaryPassword: string | null }>(`/api/users/${user.id}`, 'PATCH', patch);
      if (res.temporaryPassword) setIssued({ who: user.name, password: res.temporaryPassword });
      await load();
    } catch (problem) {
      setError(message(problem));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight text-[#0C1C33]">Accounts</h1>
          <p className="mt-1.5 text-[13px] text-slate-600">Who can sign in, and what they can open</p>
        </div>
        <Button size="sm" onClick={() => { setFormError(''); setAdding(true); }}>Add account</Button>
      </div>

      {error && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{error}</p>}

      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
        {users.map((u) => {
          const own = u.username === account.username;
          return (
            <div key={u.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#0C1C33]">{u.name}{own && ' (you)'}</p>
                <p className="text-[13px] font-mono text-slate-600 truncate">{u.username}</p>
                <StatusLabel severity={u.disabled ? 'red' : u.awaitingApproval || u.mustChangePassword ? 'amber' : 'green'}>
                  {u.awaitingApproval ? 'Signed up, awaiting approval' : u.disabled ? 'Disabled' : u.mustChangePassword ? 'Temporary password' : 'Active'}
                </StatusLabel>
                {u.awaitingApproval && (
                  <p className="mt-1 text-[13px] text-slate-600">
                    {u.teacherRecord
                      ? `Approving opens the teacher record of ${u.teacherRecord}. Check this is really them.`
                      : 'No teacher record has this email or phone number, so they would see no classes.'}
                  </p>
                )}
              </div>
              {u.awaitingApproval ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={() => void change(u, { approve: true })}>Approve</Button>
                  <Button size="sm" variant="secondary" onClick={() => void change(u, { approve: false })}>Reject</Button>
                </div>
              ) : own ? (
                <p className="text-[13px] text-slate-500">{u.role}</p>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={`Role of ${u.name}`}
                    value={u.role}
                    onChange={(e) => void change(u, { role: e.target.value as UserRole })}
                    className="min-h-[40px] px-2 bg-white border border-slate-300 rounded-lg text-[13px]"
                  >
                    {u.role === 'Admin' && <option value="Admin">Admin</option>}
                    {GRANTABLE.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                  <Button size="sm" variant="secondary" onClick={() => void change(u, { resetPassword: true })}>Reset password</Button>
                  <Button size="sm" variant="secondary" onClick={() => void change(u, { disabled: !u.disabled })}>
                    {u.disabled ? 'Enable' : 'Disable'}
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <Modal open={adding} onClose={() => setAdding(false)} title="Add account">
        <form onSubmit={create} className="space-y-4">
          <Field label="Full name">
            <input value={name} onChange={(e) => setName(e.target.value)} required className={inputClass} />
          </Field>
          <Field label="Email or phone number" hint="Staff: email. Parents: phone number.">
            <input value={username} onChange={(e) => setUsername(e.target.value)} required autoComplete="off" className={inputClass} />
          </Field>
          <Field label="Role" hint="Admin accounts can only be made on the server computer.">
            <select value={role} onChange={(e) => setRole(e.target.value as UserRole)} className={inputClass}>
              {GRANTABLE.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </Field>
          {role === 'Parent' && (
            <p className="text-[13px] font-medium text-[#B45309]">
              Do not give parents accounts yet. School records are still stored in each browser, where anyone signed in can read them.
            </p>
          )}
          {formError && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{formError}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setAdding(false)}>Cancel</Button>
            <Button type="submit">Create</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(issued)} onClose={() => setIssued(null)} title="Temporary password">
        <div className="space-y-3 text-sm">
          <p className="text-slate-600">Give this to {issued?.who}. It is shown only once, and must be changed at first sign-in.</p>
          <p className="font-mono text-xl font-semibold tracking-wider text-[#0C1C33] select-all">{issued?.password}</p>
          <div className="flex justify-end">
            <Button onClick={() => setIssued(null)}>Done</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
