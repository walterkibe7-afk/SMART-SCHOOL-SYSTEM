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
import { RecordForm, toOptions } from '../../components/ui/RecordForm';

type FinTab = 'payments' | 'unmatched' | 'balances' | 'invoices' | 'structures' | 'expenses';

export const FinanceDomain: React.FC = () => {
  const { state, role, matchPayment, recordPayment, addExpense } = useSchool();
  const [tab, setTab] = useState<FinTab>('payments');
  const [query, setQuery] = useState('');

  // Match unmatched modal
  const [matchingId, setMatchingId] = useState<string | null>(null);
  const [matchAdm, setMatchAdm] = useState('');

  // Expense modal
  const [expOpen, setExpOpen] = useState(false);
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState<'Kitchen' | 'Transport' | 'Stationery' | 'Maintenance' | 'Utilities' | 'Sports'>('Stationery');
  const [expVendor, setExpVendor] = useState('');
  const [expAmount, setExpAmount] = useState('');

  const activeStudents = state.students.filter((s) => s.status === 'Active');
  const totalTarget = activeStudents.reduce((a, s) => a + s.termFeeKES + s.transportFeeKES + s.broughtForwardKES, 0);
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
                    <th className="py-3 px-4 whitespace-nowrap text-right">Term Fee</th>
                    <th className="py-3 px-4 whitespace-nowrap text-right">Paid</th>
                    <th className="py-3 px-4 whitespace-nowrap text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[13px]">
                  {filteredBalances.slice(0, 40).map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono tabular-nums text-[#132A4A] whitespace-nowrap">{s.admissionNumber}</td>
                      <td className="py-3 px-4 font-medium text-[#0C1C33] whitespace-nowrap">{s.name}</td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">Grade {s.grade} {s.stream}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right whitespace-nowrap">{formatKES(s.termFeeKES + s.transportFeeKES + s.broughtForwardKES)}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-[#15803D] whitespace-nowrap">{formatKES(s.feePaidKES)}</td>
                      <td className={`py-3 px-4 font-mono tabular-nums text-right font-semibold whitespace-nowrap ${s.feeBalanceKES >= 25000 ? 'text-[#B91C1C]' : s.feeBalanceKES > 0 ? 'text-[#B45309]' : 'text-slate-500'}`}>
                        {formatKES(s.feeBalanceKES)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
    </div>
  );
};
