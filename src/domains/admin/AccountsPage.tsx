import React, { useCallback, useEffect, useState } from 'react';
import { RELATIONSHIPS, api, useAuth } from '../../auth';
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
  /** The other parent, who signs in to the same account with this phone number. */
  secondParent: { name: string; phone: string } | null;
  teacherRecord: string | null;
  /** What a parent said when signing up, until it is decided. */
  parentRequest: {
    relationship: string;
    secondRelationship: string | null;
    children: { admissionNumber: string; id: string | null; name: string | null; grade: number | null; stream: string | null; onFile: string[]; hasFamilyAccount: boolean }[];
    /** Children the school already has either phone number down for. */
    alreadyLinked: string[];
  } | null;
}

/** An Admin ticks the children that really are this parent's. Only those are linked. */
const ParentRequest: React.FC<{
  request: NonNullable<Row['parentRequest']>;
  phones: string[];
  onDecide: (patch: { approve: boolean; studentIds?: string[] }) => void;
}> = ({ request, phones, onDecide }) => {
  // Ticked in advance only if the school has every number on this account for the child.
  const [picked, setPicked] = useState(() => request.children.filter((c) => c.id && !c.hasFamilyAccount && phones.every((p) => c.onFile.includes(p))).map((c) => c.id as string));
  return (
    <div className="space-y-3 text-sm sm:max-w-md">
      <p className="text-[13px] text-slate-600">
        {request.secondRelationship
          ? `Say they are the ${request.relationship.toLowerCase()} and ${request.secondRelationship.toLowerCase()} of these children. Both will see them. Call both numbers and check before ticking.`
          : `Says they are the ${request.relationship.toLowerCase()} of these children. Call the number and check before ticking them.`}
      </p>
      <ul className="space-y-1">
        {request.children.map((c) => (
          <li key={c.admissionNumber}>
            {c.id ? (
              <label className="flex items-center gap-2 min-h-[36px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={picked.includes(c.id)}
                  disabled={c.hasFamilyAccount}
                  onChange={(e) => setPicked(e.target.checked ? [...picked, c.id as string] : picked.filter((x) => x !== c.id))}
                />
                <span>
                  {c.name} · Grade {c.grade} {c.stream} · <span className="font-mono">{c.admissionNumber}</span>
                  {c.onFile.length > 0 && <span className="text-[#15803D]"> (on file: {c.onFile.join(', ')})</span>}
                  {c.hasFamilyAccount && <span className="text-[#B45309]"> (already has a family account: reject this and add the parent there)</span>}
                </span>
              </label>
            ) : (
              <span className="text-[#B91C1C]">No student has the number <span className="font-mono">{c.admissionNumber}</span></span>
            )}
          </li>
        ))}
      </ul>
      {request.alreadyLinked.length > 0 && (
        <p className="text-[13px] font-medium text-[#B45309]">
          The school already has these numbers for: {request.alreadyLinked.join(', ')}. Approving opens these too.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={picked.length === 0 && request.alreadyLinked.length === 0} onClick={() => onDecide({ approve: true, studentIds: picked })}>
          Approve and link
        </Button>
        <Button size="sm" variant="secondary" onClick={() => onDecide({ approve: false })}>Reject</Button>
      </div>
    </div>
  );
};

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
  const [joining, setJoining] = useState<Row | null>(null);
  const [second, setSecond] = useState({ name: '', phone: '', relationship: '' });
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

  const join = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joining) return;
    setFormError('');
    try {
      await api(`/api/users/${joining.id}`, 'PATCH', { secondParent: second });
      setJoining(null);
      await load();
    } catch (problem) {
      setFormError(message(problem));
    }
  };

  const change = async (user: Row, patch: { role?: UserRole; disabled?: boolean; resetPassword?: boolean; approve?: boolean; studentIds?: string[]; secondParent?: null }) => {
    setError('');
    try {
      const res = await api<{ temporaryPassword: string | null }>(`/api/users/${user.id}`, 'PATCH', patch);
      if (res.temporaryPassword) setIssued({ who: user.name, password: res.temporaryPassword });
      await load();
      if (patch.secondParent === null && user.secondParent) {
        setError(`${user.secondParent.name} was removed but still knows the shared password. Reset the password of ${user.name} now.`);
      }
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
                {u.secondParent && (
                  <p className="text-[13px] text-slate-600">and {u.secondParent.name} <span className="font-mono">{u.secondParent.phone}</span></p>
                )}
                <StatusLabel severity={u.disabled ? 'red' : u.awaitingApproval || u.mustChangePassword ? 'amber' : 'green'}>
                  {u.awaitingApproval ? `${u.role} sign-up, awaiting approval` : u.disabled ? 'Disabled' : u.mustChangePassword ? 'Temporary password' : 'Active'}
                </StatusLabel>
                {u.awaitingApproval && !u.parentRequest && (
                  <p className="mt-1 text-[13px] text-slate-600">
                    {u.teacherRecord
                      ? `Approving opens the teacher record of ${u.teacherRecord}. Check this is really them.`
                      : 'No teacher record has this email or phone number, so they would see no classes.'}
                  </p>
                )}
              </div>
              {u.parentRequest ? (
                <ParentRequest request={u.parentRequest} phones={[u.username, ...(u.secondParent ? [u.secondParent.phone] : [])]} onDecide={(patch) => void change(u, patch)} />
              ) : u.awaitingApproval ? (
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
                  {u.role === 'Parent' && (u.secondParent ? (
                    <Button size="sm" variant="secondary" onClick={() => void change(u, { secondParent: null })}>Remove {u.secondParent.name}</Button>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => { setFormError(''); setSecond({ name: '', phone: '', relationship: '' }); setJoining(u); }}>Add other parent</Button>
                  ))}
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
          <Field label="Email or phone number" hint="Staff: email. Parents: phone number. Drivers: the driver phone on their bus.">
            <input value={username} onChange={(e) => setUsername(e.target.value)} required autoComplete="off" className={inputClass} />
          </Field>
          <Field label="Role" hint="Admin accounts can only be made on the server computer.">
            <select value={role} onChange={(e) => setRole(e.target.value as UserRole)} className={inputClass}>
              {GRANTABLE.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </Field>
          {role === 'Parent' && (
            <p className="text-[13px] text-slate-600">
              They see the children of the guardian record with this same phone number or email. Add it on Students &amp; Parents first.
            </p>
          )}
          {formError && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{formError}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setAdding(false)}>Cancel</Button>
            <Button type="submit">Create</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(joining)} onClose={() => setJoining(null)} title="Add other parent">
        <form onSubmit={join} className="space-y-4">
          <p className="text-[13px] text-slate-600">
            They sign in to {joining?.name}'s account with their own phone number and the same password, and see the same children. Call the number and check first.
          </p>
          <Field label="Full name">
            <input value={second.name} onChange={(e) => setSecond({ ...second, name: e.target.value })} required maxLength={100} autoComplete="off" className={inputClass} />
          </Field>
          <Field label="Phone number" hint="Children the school already has under this number open to both parents.">
            <input type="tel" value={second.phone} onChange={(e) => setSecond({ ...second, phone: e.target.value })} required autoComplete="off" className={inputClass} />
          </Field>
          <Field label="They are the children's">
            <select value={second.relationship} onChange={(e) => setSecond({ ...second, relationship: e.target.value })} required className={inputClass}>
              <option value="">Select…</option>
              {RELATIONSHIPS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </Field>
          {formError && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{formError}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setJoining(null)}>Cancel</Button>
            <Button type="submit">Add</Button>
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
