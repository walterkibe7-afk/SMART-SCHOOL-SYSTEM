import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { FeeStructure, formatKES, useSchool } from '../../data/schoolData';
import { Button, Field, Modal, inputClass } from '../../components/ui';

const PARTS = [
  ['tuitionKES', 'Tuition'],
  ['mealsKES', 'Lunch/Kitchen'],
  ['activityKES', 'Activity'],
  ['booksLevyKES', 'Books levy'],
  ['examKES', 'Exam'],
  ['developmentKES', 'Development'],
] as const;

const totalOf = (amounts: Record<(typeof PARTS)[number][0], number | string>) =>
  PARTS.reduce((sum, [key]) => sum + (Number(amounts[key]) || 0), 0);

/** What each grade pays, votehead priority order, and the current term. Only an Admin changes them. */
export const FeesTab: React.FC = () => {
  const { state, role, term, year, setFee, startTerm, setVoteheadPriorities } = useSchool();
  const [editing, setEditing] = useState<FeeStructure | null>(null);
  const [amounts, setAmounts] = useState({
    tuitionKES: '',
    mealsKES: '',
    activityKES: '',
    booksLevyKES: '',
    examKES: '',
    developmentKES: '',
  });
  const [applyNow, setApplyNow] = useState(false);
  const [starting, setStarting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [priorities, setPriorities] = useState<string[]>(state.voteheadPriorities ?? []);
  const [prioDirty, setPrioDirty] = useState(false);
  const [prioError, setPrioError] = useState('');

  useEffect(() => {
    if (!prioDirty && state.voteheadPriorities?.length) {
      setPriorities(state.voteheadPriorities);
    }
  }, [state.voteheadPriorities, prioDirty]);

  const next = term === 'Term 3' ? { year: year + 1, term: 'Term 1' } : { year, term: term === 'Term 1' ? 'Term 2' : 'Term 3' };
  const active = state.students.filter((s) => s.status === 'Active');
  const owed = active.reduce((sum, s) => sum + s.feeBalanceKES, 0);

  const open = (fee: FeeStructure) => {
    setAmounts({
      tuitionKES: String(fee.tuitionKES),
      mealsKES: String(fee.mealsKES),
      activityKES: String(fee.activityKES),
      booksLevyKES: String(fee.booksLevyKES),
      examKES: String(fee.examKES ?? 0),
      developmentKES: String(fee.developmentKES ?? 0),
    });
    setApplyNow(false);
    setError('');
    setEditing(fee);
  };

  const finish = async (action: ReturnType<typeof setFee>, close: () => void) => {
    setBusy(true);
    const res = await action;
    setBusy(false);
    if (res.ok) close();
    else setError(res.error ?? 'That did not work.');
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const body = {
      tuitionKES: Number(amounts.tuitionKES),
      mealsKES: Number(amounts.mealsKES),
      activityKES: Number(amounts.activityKES),
      booksLevyKES: Number(amounts.booksLevyKES),
      examKES: Number(amounts.examKES),
      developmentKES: Number(amounts.developmentKES),
      applyNow,
    };
    void finish(setFee(editing.grade, body), () => setEditing(null));
  };

  const movePriority = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= priorities.length) return;
    const nextList = [...priorities];
    [nextList[idx], nextList[target]] = [nextList[target], nextList[idx]];
    setPriorities(nextList);
    setPrioDirty(true);
    setPrioError('');
  };

  const savePriorities = async () => {
    setBusy(true);
    setPrioError('');
    const res = await setVoteheadPriorities(priorities);
    setBusy(false);
    if (res.ok) setPrioDirty(false);
    else setPrioError(res.error ?? 'Could not save votehead priority.');
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[13px] text-slate-600">Current term</p>
          <p className="text-lg font-semibold text-[#0C1C33]">{term} {year}</p>
        </div>
        {role === 'Admin' && (
          <Button size="sm" variant="secondary" onClick={() => { setError(''); setStarting(true); }}>
            Start {next.term} {next.year}
          </Button>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
                <th className="py-3 px-4 whitespace-nowrap">Grade</th>
                {PARTS.map(([key, label]) => <th key={key} className="py-3 px-4 whitespace-nowrap text-right">{label}</th>)}
                <th className="py-3 px-4 whitespace-nowrap text-right">Term total</th>
                {role === 'Admin' && <th className="py-3 px-4"><span className="sr-only">Change</span></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[13px] font-mono tabular-nums">
              {state.feeStructures.map((fee) => (
                <tr key={fee.id}>
                  <td className="py-3 px-4 font-sans font-semibold text-[#0C1C33] whitespace-nowrap">Grade {fee.grade}</td>
                  {PARTS.map(([key]) => <td key={key} className="py-3 px-4 text-right whitespace-nowrap">{formatKES(fee[key] ?? 0)}</td>)}
                  <td className="py-3 px-4 text-right font-semibold text-[#132A4A] whitespace-nowrap">{formatKES(totalOf(fee))}</td>
                  {role === 'Admin' && (
                    <td className="py-2 px-4 text-right font-sans">
                      <Button size="sm" variant="secondary" aria-label={`Change Grade ${fee.grade} fees`} onClick={() => open(fee)}>Change</Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {priorities.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#0C1C33]">Payment Allocation Priority Order</h3>
              <p className="text-[12px] text-slate-500">When a payment is recorded, funds are allocated across voteheads in this order.</p>
            </div>
            {role === 'Admin' && prioDirty && (
              <div className="flex items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => { setPriorities(state.voteheadPriorities); setPrioDirty(false); }}>Reset</Button>
                <Button size="sm" variant="primary" disabled={busy} onClick={savePriorities}>Save priority</Button>
              </div>
            )}
          </div>
          {prioError && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{prioError}</p>}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {priorities.map((vh, idx) => (
              <div key={vh} className="flex items-center justify-between px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-[13px]">
                <span className="font-medium text-[#0C1C33]">
                  <span className="font-mono text-slate-500 mr-2">{idx + 1}.</span>{vh}
                </span>
                {role === 'Admin' && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => movePriority(idx, -1)}
                      className="p-1 rounded hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
                      aria-label={`Move ${vh} up`}
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === priorities.length - 1}
                      onClick={() => movePriority(idx, 1)}
                      className="p-1 rounded hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
                      aria-label={`Move ${vh} down`}
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title={`Grade ${editing?.grade} fees`}>
        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {PARTS.map(([key, label]) => (
              <Field key={key} label={`${label} (KES)`}>
                <input
                  type="number" min={0} max={1000000} required value={amounts[key]}
                  onChange={(e) => setAmounts({ ...amounts, [key]: e.target.value })} className={inputClass}
                />
              </Field>
            ))}
          </div>
          <p className="text-sm font-semibold text-[#0C1C33]">Term total: {formatKES(totalOf(amounts))}</p>
          <label className="flex items-start gap-2 text-sm text-slate-700 cursor-pointer">
            <input type="checkbox" className="mt-1" checked={applyNow} onChange={(e) => setApplyNow(e.target.checked)} />
            <span>
              Also change this term's fee for the {active.filter((s) => s.grade === editing?.grade).length} pupils already in Grade {editing?.grade}.
              Otherwise it applies to new pupils now and to everyone from next term.
            </span>
          </label>
          {error && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
            <Button type="submit" disabled={busy}>Save</Button>
          </div>
        </form>
      </Modal>

      <Modal open={starting} onClose={() => setStarting(false)} title={`Start ${next.term} ${next.year}?`}>
        <div className="space-y-4 text-sm text-slate-700">
          <p>
            All {active.length} pupils are charged the new term's fee. The {formatKES(owed)} still owed is carried over, and so is anything overpaid. Historical fee ledgers for {term} {year} will be archived automatically.
          </p>
          {next.term === 'Term 1' && <p className="font-medium text-[#B45309]">Pupils are not moved up a grade. Use Bulk Class Promotion in Students &amp; Parents if moving classes for the new year.</p>}
          <p className="font-medium">This cannot be undone.</p>
          {error && <p role="alert" className="font-medium text-[#B91C1C]">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setStarting(false)}>Cancel</Button>
            <Button disabled={busy} onClick={() => void finish(startTerm(next), () => setStarting(false))}>Start {next.term} {next.year}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
