import React from 'react';
import { Printer } from 'lucide-react';
import {
  Student,
  formatDateDDMMYYYY,
  formatDateTimeEAT,
  formatKES,
  useSchool,
} from '../../data/schoolData';
import { Button, Modal } from '../../components/ui';

interface Props {
  student: Student | null;
  onClose: () => void;
}

export const FeeStatementModal: React.FC<Props> = ({ student, onClose }) => {
  const { state, year, term, today } = useSchool();
  if (!student) return null;

  const fee = state.feeStructures.find((f) => f.grade === student.grade);
  const penalties = state.feePenalties.filter(
    (p) => p.studentId === student.id && p.year === year && p.term === term,
  );
  const receipts = state.payments.filter((p) => p.matchedStudentId === student.id);
  const snapshots = state.feeLedgerSnapshots.filter((l) => l.studentId === student.id);

  const voteheadCharges = [
    { label: 'Tuition', amount: fee?.tuitionKES ?? student.termFeeKES },
    { label: 'Lunch / Kitchen', amount: fee?.mealsKES ?? 0 },
    { label: 'Activity', amount: fee?.activityKES ?? 0 },
    { label: 'Books Levy', amount: fee?.booksLevyKES ?? 0 },
    { label: 'Exam', amount: fee?.examKES ?? 0 },
    { label: 'Development', amount: fee?.developmentKES ?? 0 },
    { label: 'Transport', amount: student.transportFeeKES },
  ].filter((v) => v.amount > 0);

  const totalBilled =
    student.broughtForwardKES + student.termFeeKES + student.transportFeeKES + (student.penaltiesKES ?? 0);

  return (
    <Modal open={Boolean(student)} onClose={onClose} title={`Fee Statement · ${student.admissionNumber}`}>
      <div className="print-sheet space-y-5 text-[13px] text-[#0C1C33]">
        <div className="flex items-start justify-between border-b border-slate-200 pb-3">
          <div>
            <p className="text-[11px] uppercase tracking-wider font-semibold text-slate-500">Mlimani Ridge Academy</p>
            <h3 className="text-lg font-bold text-[#0C1C33]">Student Fee Statement</h3>
            <p className="text-xs text-slate-600">
              {term} {year} · Printed {formatDateDDMMYYYY(today)}
            </p>
          </div>
          <Button size="sm" variant="secondary" className="print:hidden" onClick={() => window.print()}>
            <Printer className="w-4 h-4 mr-1.5" />
            Print Statement
          </Button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3">
          <div>
            <p className="text-[11px] text-slate-500">Student</p>
            <p className="font-semibold">{student.name}</p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Admission No.</p>
            <p className="font-mono font-semibold">{student.admissionNumber}</p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Class</p>
            <p className="font-semibold">Grade {student.grade} {student.stream}</p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Status</p>
            <p className="font-semibold">{student.status}</p>
          </div>
        </div>

        {/* Opening B/F & Term Charges */}
        <div>
          <h4 className="font-semibold text-xs uppercase tracking-wider text-slate-500 mb-2">Opening Balance &amp; Term Charges</h4>
          <table className="w-full border-collapse border border-slate-200">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[12px] text-slate-600">
                <th className="py-2 px-3 text-left">Votehead / Item</th>
                <th className="py-2 px-3 text-right">Amount (KES)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
              <tr>
                <td className="py-2 px-3 font-sans">
                  {student.broughtForwardKES < 0 ? 'Opening Credit Brought Forward (Overpayment B/F)' : 'Opening Balance Brought Forward (B/F)'}
                </td>
                <td className={`py-2 px-3 text-right font-semibold ${student.broughtForwardKES < 0 ? 'text-[#15803D]' : ''}`}>
                  {student.broughtForwardKES < 0
                    ? `-${formatKES(Math.abs(student.broughtForwardKES))}`
                    : formatKES(student.broughtForwardKES)}
                </td>
              </tr>
              {voteheadCharges.map((v) => (
                <tr key={v.label}>
                  <td className="py-2 px-3 font-sans">{v.label}</td>
                  <td className="py-2 px-3 text-right">{formatKES(v.amount)}</td>
                </tr>
              ))}
              {penalties.map((p) => (
                <tr key={p.id} className="bg-amber-50/40">
                  <td className="py-2 px-3 font-sans">
                    <span className="font-medium text-[#B45309]">Penalty · {p.category}:</span> {p.reason}
                  </td>
                  <td className="py-2 px-3 text-right text-[#B45309]">{formatKES(p.amountKES)}</td>
                </tr>
              ))}
              <tr className="bg-slate-50 font-semibold border-t border-slate-200">
                <td className="py-2 px-3 font-sans">Total Net Billed</td>
                <td className="py-2 px-3 text-right">{formatKES(totalBilled)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Itemized Receipts */}
        <div>
          <h4 className="font-semibold text-xs uppercase tracking-wider text-slate-500 mb-2">Itemized Receipts &amp; M-Pesa Codes</h4>
          {receipts.length === 0 ? (
            <p className="text-slate-500 italic">No payments recorded yet.</p>
          ) : (
            <table className="w-full border-collapse border border-slate-200">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[12px] text-slate-600">
                  <th className="py-2 px-3 text-left">Date</th>
                  <th className="py-2 px-3 text-left">Receipt / M-Pesa Code</th>
                  <th className="py-2 px-3 text-left">Method</th>
                  <th className="py-2 px-3 text-left">Votehead Allocation</th>
                  <th className="py-2 px-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums text-[12px]">
                {receipts.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 px-3 whitespace-nowrap">{formatDateTimeEAT(r.paidAt)}</td>
                    <td className="py-2 px-3 font-semibold text-[#132A4A]">{r.receiptCode}</td>
                    <td className="py-2 px-3 font-sans">{r.method}</td>
                    <td className="py-2 px-3 font-sans text-slate-600">
                      {r.allocations && r.allocations.length > 0
                        ? r.allocations.map((a) => `${a.votehead}: ${formatKES(a.amountKES)}`).join(' · ')
                        : '—'}
                    </td>
                    <td className="py-2 px-3 text-right font-semibold text-[#15803D]">{formatKES(r.amountKES)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Closing Balance */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#F0F4F8] border border-[#BCCCDC] rounded-lg p-3.5">
          <div>
            <p className="text-xs text-slate-600">Total Paid This Term</p>
            <p className="text-base font-bold font-mono tabular-nums text-[#15803D]">{formatKES(student.feePaidKES)}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-slate-600">
              {(student.creditKES ?? 0) > 0 ? 'Closing Credit Carried Forward' : 'Closing Balance Due'}
            </p>
            <p className={`text-lg font-bold font-mono tabular-nums ${(student.creditKES ?? 0) > 0 || student.feeBalanceKES === 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'}`}>
              {(student.creditKES ?? 0) > 0 ? `+${formatKES(student.creditKES)} Credit` : formatKES(student.feeBalanceKES)}
            </p>
          </div>
        </div>

        {/* Historical Term Ledgers */}
        {snapshots.length > 0 && (
          <div>
            <h4 className="font-semibold text-xs uppercase tracking-wider text-slate-500 mb-2">Previous Term Ledgers</h4>
            <table className="w-full border-collapse border border-slate-200 text-[12px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-1.5 px-3 text-left">Term</th>
                  <th className="py-1.5 px-3 text-left">Class</th>
                  <th className="py-1.5 px-3 text-right">B/F</th>
                  <th className="py-1.5 px-3 text-right">Billed</th>
                  <th className="py-1.5 px-3 text-right">Paid</th>
                  <th className="py-1.5 px-3 text-right">Closing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                {snapshots.map((l) => (
                  <tr key={l.id}>
                    <td className="py-1.5 px-3 font-sans">{l.term} {l.year}</td>
                    <td className="py-1.5 px-3 font-sans">G{l.grade} {l.stream}</td>
                    <td className="py-1.5 px-3 text-right">{formatKES(l.broughtForwardKES)}</td>
                    <td className="py-1.5 px-3 text-right">
                      {formatKES(l.tuitionKES + l.mealsKES + l.activityKES + l.booksLevyKES + l.examKES + l.developmentKES + l.transportKES + l.penaltiesKES)}
                    </td>
                    <td className="py-1.5 px-3 text-right text-[#15803D]">{formatKES(l.paidKES)}</td>
                    <td className="py-1.5 px-3 text-right font-semibold">{formatKES(l.closingBalanceKES)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
};
