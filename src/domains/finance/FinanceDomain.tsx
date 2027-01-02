import React, { useMemo, useState } from 'react';
import {
  MpesaPayment,
  formatDateDDMMYYYY,
  formatDateTimeEAT,
  formatKES,
  useSchool,
} from '../../data/schoolData';
import {
  Button,
  Field,
  Modal,
  PageHeader,
  SearchInput,
  SegmentedTabs,
  StatCard,
  StatusLabel,
  inputClass,
} from '../../components/ui';
import { FeesTab } from './FeesTab';
import { FeeStatementModal } from './FeeStatementModal';
import { TermNewsletterModal } from './TermNewsletterModal';
import { RecordForm, toOptions } from '../../components/ui/RecordForm';
import type { FeePenalty, Student } from '../../data/schoolData';

type FinTab = 'payments' | 'unmatched' | 'balances' | 'voteheads' | 'penalties' | 'invoices' | 'structures' | 'expenses';

export const FinanceDomain: React.FC = () => {
  const { state, matchPayment, recordPayment, addExpense, adjustBroughtForward, addPenalty } = useSchool();
  const [tab, setTab] = useState<FinTab>('payments');
  const [query, setQuery] = useState('');

  // Match unmatched modal
  const [matchingId, setMatchingId] = useState<string | null>(null);
  const [matchAdm, setMatchAdm] = useState('');

  // Printable modals
  const [statementStudent, setStatementStudent] = useState<Student | null>(null);
  const [newsletterStudent, setNewsletterStudent] = useState<Student | null>(null);

  // Brought-Forward adjustment modal
  const [bfStudent, setBfStudent] = useState<Student | null>(null);
  const [bfMode, setBfMode] = useState<'set' | 'adjust'>('set');
  const [bfAmount, setBfAmount] = useState('');
  const [bfReason, setBfReason] = useState('');
  const [bfError, setBfError] = useState('');
  const [bfBusy, setBfBusy] = useState(false);

  // Reasoned Penalty modal
  const [penStudent, setPenStudent] = useState<Student | null>(null);
  const [penCategory, setPenCategory] = useState<FeePenalty['category']>('Lost Library Book');
  const [penAmount, setPenAmount] = useState('');
  const [penReason, setPenReason] = useState('');
  const [penError, setPenError] = useState('');
  const [penBusy, setPenBusy] = useState(false);

  // Expense modal
  const [expOpen, setExpOpen] = useState(false);
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState<'Kitchen' | 'Transport' | 'Stationery' | 'Maintenance' | 'Utilities' | 'Sports'>('Stationery');
  const [expVendor, setExpVendor] = useState('');
  const [expAmount, setExpAmount] = useState('');

  const activeStudents = state.students.filter((s) => s.status === 'Active');
  const totalTarget = activeStudents.reduce((a, s) => a + s.termFeeKES + s.transportFeeKES + s.broughtForwardKES + (s.penaltiesKES ?? 0), 0);
  const totalCollected = activeStudents.reduce((a, s) => a + s.feePaidKES, 0);
  const totalArrears = activeStudents.reduce((a, s) => a + s.feeBalanceKES, 0);
  const unmatchedPayments = state.payments.filter((p) => p.status === 'Unmatched');

  const filteredBalances = useMemo(() => {
    const q = query.trim().toLowerCase();
    return activeStudents
      .filter((s) =>
        !q || s.name.toLowerCase().includes(q) || s.admissionNumber.toLowerCase().includes(q),
      )
      .sort((a, b) => b.feeBalanceKES - a.feeBalanceKES);
  }, [activeStudents, query]);

  const handleAddExpense = () => {
    const amt = Number(expAmount);
    if (!expTitle.trim() || !expVendor.trim() || !amt || amt <= 0) return;
    addExpense({
      title: expTitle.trim(),
      category: expCategory,
      vendor: expVendor.trim(),
      amountKES: amt,
    });
    setExpTitle('');
    setExpVendor('');
    setExpAmount('');
    setExpOpen(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Finance"
        subtitle="Payments received, balances and expenses"
        domain="finance"
        action={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setExpOpen(true)}>
              Log expense
            </Button>
            <RecordForm
              button="Record payment"
              title="Record a payment received"
              variant="accent"
              fields={[
                { name: 'accountNumber', label: 'Admission number the payer gave' },
                { name: 'amountKES', label: 'Amount (KES)', type: 'number' },
                { name: 'method', label: 'Paid by', type: 'select', options: toOptions(['M-Pesa Paybill', 'Bank Transfer', 'Cash']) },
                { name: 'receiptCode', label: 'Receipt number' },
                { name: 'payerName', label: 'Payer name', optional: true },
                { name: 'payerPhone', label: 'Payer phone', optional: true },
              ]}
              onSave={async (v) => {
                const res = await recordPayment({
                  accountNumber: v.accountNumber, amountKES: Number(v.amountKES), receiptCode: v.receiptCode,
                  method: v.method as MpesaPayment['method'], payerName: v.payerName, payerPhone: v.payerPhone,
                });
                return res.ok ? undefined : res.error;
              }}
            />
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Collected this term" value={formatKES(totalCollected)} sublabel={`Target ${formatKES(totalTarget)}`} />
        <StatCard label="Outstanding arrears" value={formatKES(totalArrears)} severity={totalArrears > 400000 ? 'red' : 'amber'} />
        <StatCard label="Unmatched Paybill" value={String(unmatchedPayments.length)} sublabel={formatKES(unmatchedPayments.reduce((a, p) => a + p.amountKES, 0))} severity={unmatchedPayments.length > 0 ? 'red' : 'green'} />
        <StatCard label="Expenses pending" value={String(state.expenses.filter((e) => e.status === 'Pending approval').length)} sublabel="Approval limit KES 50,000" />
      </div>

      <SegmentedTabs
        tabs={[
          { id: 'payments', label: 'Payments', count: state.payments.length },
          { id: 'unmatched', label: 'Unmatched Queue', count: unmatchedPayments.length },
          { id: 'balances', label: 'Student Balances' },
          { id: 'voteheads', label: 'Votehead Collections' },
          { id: 'penalties', label: 'Penalties', count: state.feePenalties?.length ?? 0 },
          { id: 'invoices', label: 'Invoices' },
          { id: 'structures', label: 'Fees & Term' },
          { id: 'expenses', label: 'Expenses' },
        ]}
        active={tab}
        onChange={(id) => setTab(id as FinTab)}
      />

      {tab === 'payments' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">Receipt</th>
                  <th className="py-3 px-4 whitespace-nowrap">Account No.</th>
                  <th className="py-3 px-4 whitespace-nowrap">Payer</th>
                  <th className="py-3 px-4 whitespace-nowrap">Method</th>
                  <th className="py-3 px-4 whitespace-nowrap">Votehead Allocation</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Amount</th>
                  <th className="py-3 px-4 whitespace-nowrap">Date &amp; Time</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {state.payments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono tabular-nums font-medium text-[#132A4A] whitespace-nowrap">{p.receiptCode}</td>
                    <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">{p.accountNumber}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <p className="font-medium text-[#0C1C33]">{p.payerName}</p>
                      <p className="text-[12px] text-slate-500 font-mono tabular-nums">{p.payerPhone}</p>
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{p.method}</td>
                    <td className="py-3 px-4 text-[12px] text-slate-600">
                      {p.allocations && p.allocations.length > 0
                        ? p.allocations.map((a) => `${a.votehead}: ${formatKES(a.amountKES)}`).join(' · ')
                        : '—'}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums font-semibold text-right text-[#0C1C33] whitespace-nowrap">{formatKES(p.amountKES)}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">{formatDateTimeEAT(p.paidAt)}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusLabel severity={p.status === 'Matched' ? 'green' : 'red'}>{p.status}</StatusLabel>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'unmatched' && (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {unmatchedPayments.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">All payments are matched to student accounts.</p>
          ) : (
            unmatchedPayments.map((p) => (
              <div key={p.id} className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-[#0C1C33] font-mono tabular-nums">
                    {p.receiptCode} · {formatKES(p.amountKES)}
                  </p>
                  <p className="text-[13px] text-slate-600 mt-0.5">
                    Typed account: <span className="font-mono font-semibold text-[#B91C1C]">{p.accountNumber}</span> · {p.payerName} ({p.payerPhone})
                  </p>
                  <p className="text-[12px] font-mono tabular-nums text-slate-500 mt-0.5">{formatDateTimeEAT(p.paidAt)}</p>
                </div>
                <Button size="sm" variant="primary" onClick={() => setMatchingId(p.id)}>
                  Match to student
                </Button>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'balances' && (
        <div className="space-y-4">
          <SearchInput value={query} onChange={setQuery} placeholder="Search student name or admission number..." />
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
                    <th className="py-3 px-4 whitespace-nowrap">Admission No.</th>
                    <th className="py-3 px-4 whitespace-nowrap">Student</th>
                    <th className="py-3 px-4 whitespace-nowrap">Class</th>
                    <th className="py-3 px-4 whitespace-nowrap text-right">B/F</th>
                    <th className="py-3 px-4 whitespace-nowrap text-right">Term + Bus + Pen.</th>
                    <th className="py-3 px-4 whitespace-nowrap text-right">Paid</th>
                    <th className="py-3 px-4 whitespace-nowrap text-right">Balance</th>
                    <th className="py-3 px-4 whitespace-nowrap text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[13px]">
                  {filteredBalances.slice(0, 40).map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono tabular-nums text-[#132A4A] whitespace-nowrap">{s.admissionNumber}</td>
                      <td className="py-3 px-4 font-medium text-[#0C1C33] whitespace-nowrap">{s.name}</td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">Grade {s.grade} {s.stream}</td>
                      <td className={`py-3 px-4 font-mono tabular-nums text-right whitespace-nowrap ${s.broughtForwardKES < 0 ? 'text-[#15803D]' : ''}`}>
                        {s.broughtForwardKES < 0 ? `-${formatKES(Math.abs(s.broughtForwardKES))} Cr` : formatKES(s.broughtForwardKES)}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right whitespace-nowrap">{formatKES(s.termFeeKES + s.transportFeeKES + (s.penaltiesKES ?? 0))}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-[#15803D] whitespace-nowrap">{formatKES(s.feePaidKES)}</td>
                      <td className={`py-3 px-4 font-mono tabular-nums text-right font-semibold whitespace-nowrap ${(s.creditKES ?? 0) > 0 ? 'text-[#15803D]' : s.feeBalanceKES >= 25000 ? 'text-[#B91C1C]' : s.feeBalanceKES > 0 ? 'text-[#B45309]' : 'text-slate-500'}`}>
                        {(s.creditKES ?? 0) > 0 ? `+${formatKES(s.creditKES)} Cr` : formatKES(s.feeBalanceKES)}
                      </td>
                      <td className="py-2 px-4 text-right whitespace-nowrap space-x-1">
                        <Button size="sm" variant="ghost" onClick={() => { setBfStudent(s); setBfMode('set'); setBfAmount(String(s.broughtForwardKES)); setBfReason(''); setBfError(''); }}>
                          B/F
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => { setPenStudent(s); setPenCategory('Lost Library Book'); setPenAmount(''); setPenReason(''); setPenError(''); }}>
                          Penalty
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => setStatementStudent(s)}>
                          Statement
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => setNewsletterStudent(s)}>
                          Newsletter
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'voteheads' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">Priority</th>
                  <th className="py-3 px-4 whitespace-nowrap">Votehead</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Charged</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Collected</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Outstanding</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px] font-mono tabular-nums">
                {(state.voteheadCollections ?? []).map((vc) => (
                  <tr key={vc.votehead} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 text-slate-500">{vc.priority}</td>
                    <td className="py-3 px-4 font-sans font-semibold text-[#0C1C33]">{vc.votehead}</td>
                    <td className="py-3 px-4 text-right">{formatKES(vc.chargedKES)}</td>
                    <td className="py-3 px-4 text-right font-semibold text-[#15803D]">{formatKES(vc.collectedKES)}</td>
                    <td className="py-3 px-4 text-right text-[#B45309]">{formatKES(vc.outstandingKES)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'penalties' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">Date</th>
                  <th className="py-3 px-4 whitespace-nowrap">Student</th>
                  <th className="py-3 px-4 whitespace-nowrap">Category</th>
                  <th className="py-3 px-4">Reason</th>
                  <th className="py-3 px-4 whitespace-nowrap">Recorded By</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {(state.feePenalties ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 px-4 text-center text-slate-500">No reasoned fee penalties recorded yet.</td>
                  </tr>
                ) : (
                  (state.feePenalties ?? []).map((fp) => (
                    <tr key={fp.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">{formatDateTimeEAT(fp.createdAt)}</td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <p className="font-medium text-[#0C1C33]">{fp.studentName}</p>
                        <p className="text-[12px] font-mono text-slate-500">{fp.admissionNumber} · {fp.term} {fp.year}</p>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusLabel severity="amber">{fp.category}</StatusLabel>
                      </td>
                      <td className="py-3 px-4 text-slate-700">{fp.reason}</td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{fp.recordedBy}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right font-semibold text-[#B91C1C] whitespace-nowrap">{formatKES(fp.amountKES)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'invoices' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">Invoice</th>
                  <th className="py-3 px-4 whitespace-nowrap">Student</th>
                  <th className="py-3 px-4 whitespace-nowrap">Due Date</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Total</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Paid</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {state.invoices.slice(0, 35).map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono tabular-nums font-medium text-[#132A4A] whitespace-nowrap">{inv.invoiceNumber}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <p className="font-medium text-[#0C1C33]">{inv.studentName}</p>
                      <p className="text-[12px] font-mono text-slate-500">{inv.admissionNumber} · G{inv.grade}</p>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">{formatDateDDMMYYYY(inv.dueDate)}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right whitespace-nowrap">{formatKES(inv.totalKES)}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right whitespace-nowrap">{formatKES(inv.paidKES)}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusLabel severity={inv.status === 'Paid' ? 'green' : inv.status === 'Overdue' ? 'red' : 'amber'}>
                        {inv.status}
                      </StatusLabel>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'structures' && <FeesTab />}

      {tab === 'expenses' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">Date</th>
                  <th className="py-3 px-4">Item</th>
                  <th className="py-3 px-4 whitespace-nowrap">Category</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Amount</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {state.expenses.map((ex) => (
                  <tr key={ex.id}>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">{formatDateDDMMYYYY(ex.date)}</td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-[#0C1C33]">{ex.title}</p>
                      <p className="text-[12px] text-slate-500">{ex.vendor} · {ex.requestedBy}</p>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{ex.category}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right font-semibold whitespace-nowrap">{formatKES(ex.amountKES)}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusLabel severity={ex.status === 'Approved' ? 'green' : ex.status === 'Rejected' ? 'red' : 'amber'}>
                        {ex.status}
                      </StatusLabel>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Match Unmatched Modal */}
      <Modal open={Boolean(matchingId)} onClose={() => setMatchingId(null)} title="Match Paybill Payment">
        <div className="space-y-4">
          <Field label="Select student admission number">
            <select value={matchAdm} onChange={(e) => setMatchAdm(e.target.value)} className={inputClass}>
              <option value="">Select…</option>
              {activeStudents.map((s) => (
                <option key={s.id} value={s.admissionNumber}>
                  {s.admissionNumber} — {s.name} (Grade {s.grade} {s.stream})
                </option>
              ))}
            </select>
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setMatchingId(null)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => {
                if (matchingId) matchPayment(matchingId, matchAdm);
                setMatchingId(null);
              }}
            >
              Confirm match
            </Button>
          </div>
        </div>
      </Modal>

      {/* Add Expense Modal */}
      <Modal open={expOpen} onClose={() => setExpOpen(false)} title="Record school expense">
        <div className="space-y-4">
          <p className="text-[13px] text-slate-600">
            Expenses over <strong>KES 50,000</strong> are automatically routed to the Admin Approvals Queue.
          </p>
          <Field label="Title">
            <input value={expTitle} onChange={(e) => setExpTitle(e.target.value)} placeholder="e.g. Science lab glassware" className={inputClass} />
          </Field>
          <Field label="Vendor">
            <input value={expVendor} onChange={(e) => setExpVendor(e.target.value)} placeholder="e.g. Nairobi Supplies Ltd" className={inputClass} />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Category">
              <select value={expCategory} onChange={(e) => setExpCategory(e.target.value as typeof expCategory)} className={inputClass}>
                {['Kitchen', 'Transport', 'Stationery', 'Maintenance', 'Utilities', 'Sports'].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field label="Amount (KES)">
              <input type="number" value={expAmount} onChange={(e) => setExpAmount(e.target.value)} className={inputClass} />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setExpOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleAddExpense}>Save expense</Button>
          </div>
        </div>
      </Modal>
      {/* Brought-Forward Adjustment Modal */}
      <Modal open={Boolean(bfStudent)} onClose={() => setBfStudent(null)} title={`Brought-Forward Balance · ${bfStudent?.name ?? ''}`}>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!bfStudent) return;
            setBfBusy(true);
            setBfError('');
            const res = await adjustBroughtForward({
              studentId: bfStudent.id,
              mode: bfMode,
              amountKES: Number(bfAmount),
              reason: bfReason.trim(),
            });
            setBfBusy(false);
            if (res.ok) setBfStudent(null);
            else setBfError(res.error ?? 'Could not update B/F balance.');
          }}
        >
          <p className="text-[13px] text-slate-600">
            Enter a positive amount for arrears owed from prior terms, or a negative amount for an overpayment credit carried forward.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Action">
              <select value={bfMode} onChange={(e) => setBfMode(e.target.value as 'set' | 'adjust')} className={inputClass}>
                <option value="set">Set exact B/F balance</option>
                <option value="adjust">Add/subtract adjustment</option>
              </select>
            </Field>
            <Field label="Amount (KES)">
              <input type="number" step="0.01" required value={bfAmount} onChange={(e) => setBfAmount(e.target.value)} className={inputClass} />
            </Field>
          </div>
          <Field label="Mandatory reason (logged in audit trail)">
            <input required maxLength={300} value={bfReason} onChange={(e) => setBfReason(e.target.value)} placeholder="e.g. Prior year balance reconciliation" className={inputClass} />
          </Field>
          {bfError && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{bfError}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setBfStudent(null)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={bfBusy}>Save B/F</Button>
          </div>
        </form>
      </Modal>

      {/* Apply Reasoned Penalty Modal */}
      <Modal open={Boolean(penStudent)} onClose={() => setPenStudent(null)} title={`Apply Fee Penalty · ${penStudent?.name ?? ''}`}>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!penStudent) return;
            setPenBusy(true);
            setPenError('');
            const res = await addPenalty({
              studentId: penStudent.id,
              category: penCategory,
              amountKES: Number(penAmount),
              reason: penReason.trim(),
            });
            setPenBusy(false);
            if (res.ok) setPenStudent(null);
            else setPenError(res.error ?? 'Could not apply penalty.');
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Category">
              <select value={penCategory} onChange={(e) => setPenCategory(e.target.value as FeePenalty['category'])} className={inputClass}>
                {(['Lost Library Book', 'Broken Lab Equipment', 'Late Fee', 'Damage', 'Other'] as const).map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field label="Amount (KES)">
              <input type="number" min={1} max={1000000} step="0.01" required value={penAmount} onChange={(e) => setPenAmount(e.target.value)} className={inputClass} />
            </Field>
          </div>
          <Field label="Mandatory reason (logged in audit trail)">
            <input required maxLength={300} value={penReason} onChange={(e) => setPenReason(e.target.value)} placeholder="e.g. Lost Oxford Primary Atlas" className={inputClass} />
          </Field>
          {penError && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{penError}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setPenStudent(null)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={penBusy}>Apply Penalty</Button>
          </div>
        </form>
      </Modal>

      <FeeStatementModal student={statementStudent} onClose={() => setStatementStudent(null)} />
      <TermNewsletterModal student={newsletterStudent} onClose={() => setNewsletterStudent(null)} />
    </div>
  );
};
