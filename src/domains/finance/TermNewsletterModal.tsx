import React from 'react';
import { CalendarDays, Printer } from 'lucide-react';
import {
  Student,
  formatDateDDMMYYYY,
  formatKES,
  useSchool,
} from '../../data/schoolData';
import { Button, Modal } from '../../components/ui';
import { comingUp } from '../calendar/CalendarList';

interface Props {
  student: Student | null;
  onClose: () => void;
}

export const TermNewsletterModal: React.FC<Props> = ({ student, onClose }) => {
  const { state, year, term, today } = useSchool();
  if (!student) return null;

  const upcoming = comingUp(state.calendar, today);
  const totalCharges = student.termFeeKES + student.transportFeeKES + (student.penaltiesKES ?? 0);

  return (
    <Modal open={Boolean(student)} onClose={onClose} title={`Term Closing Slip & Newsletter · ${student.admissionNumber}`}>
      <div className="print-sheet space-y-5 text-[13px] text-[#0C1C33]">
        <div className="flex items-start justify-between border-b border-slate-200 pb-3">
          <div>
            <p className="text-[11px] uppercase tracking-wider font-semibold text-slate-500">Mlimani Ridge Academy</p>
            <h3 className="text-lg font-bold text-[#0C1C33]">Term Closing Fee Slip &amp; Events Newsletter</h3>
            <p className="text-xs text-slate-600">
              {term} {year} · Issued {formatDateDDMMYYYY(today)}
            </p>
          </div>
          <Button size="sm" variant="secondary" className="print:hidden" onClick={() => window.print()}>
            <Printer className="w-4 h-4 mr-1.5" />
            Print Newsletter
          </Button>
        </div>

        {/* Fee Slip */}
        <div className="border border-slate-200 rounded-lg overflow-hidden">
          <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[#0C1C33]">
              {student.name} ({student.admissionNumber})
            </span>
            <span className="text-xs text-slate-600">Grade {student.grade} {student.stream}</span>
          </div>
          <div className="p-4 grid grid-cols-2 sm:grid-cols-5 gap-3 font-mono tabular-nums">
            <div>
              <p className="font-sans text-[11px] text-slate-500">Opening B/F</p>
              <p className="font-semibold">
                {student.broughtForwardKES < 0
                  ? `-${formatKES(Math.abs(student.broughtForwardKES))} (Credit)`
                  : formatKES(student.broughtForwardKES)}
              </p>
            </div>
            <div>
              <p className="font-sans text-[11px] text-slate-500">Term Charges</p>
              <p className="font-semibold">{formatKES(totalCharges)}</p>
            </div>
            <div>
              <p className="font-sans text-[11px] text-slate-500">Paid This Term</p>
              <p className="font-semibold text-[#15803D]">{formatKES(student.feePaidKES)}</p>
            </div>
            <div className="col-span-2 sm:text-right">
              <p className="font-sans text-[11px] text-slate-500">
                {(student.creditKES ?? 0) > 0 ? 'Credit Carried Forward' : 'Closing Fee Balance'}
              </p>
              <p className={`text-base font-bold ${(student.creditKES ?? 0) > 0 || student.feeBalanceKES === 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'}`}>
                {(student.creditKES ?? 0) > 0 ? `+${formatKES(student.creditKES)} Credit` : formatKES(student.feeBalanceKES)}
              </p>
            </div>
          </div>
          <div className="bg-[#F6F7F9] px-4 py-2 border-t border-slate-200 text-xs text-slate-600">
            Please quote admission number <strong className="font-mono text-[#0C1C33]">{student.admissionNumber}</strong> when paying via M-Pesa Paybill or Bank Transfer before the next term opens.
          </div>
        </div>

        {/* Upcoming Term Dates & School Calendar */}
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-[#132A4A]" />
            <h4 className="font-semibold text-sm text-[#0C1C33]">Upcoming Term Dates &amp; School Events</h4>
          </div>
          {upcoming.length === 0 ? (
            <p className="text-slate-500 text-sm">No upcoming term dates or events have been published on the school calendar yet.</p>
          ) : (
            <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
              {upcoming.map((ev) => (
                <div key={ev.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="inline-block text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded bg-slate-100 text-slate-700 mr-2">
                      {ev.kind}
                    </span>
                    <span className="font-medium text-[#0C1C33]">{ev.title}</span>
                  </div>
                  <span className="font-mono tabular-nums text-xs text-slate-600">
                    {formatDateDDMMYYYY(ev.starts)}
                    {ev.ends && ev.ends !== ev.starts ? ` – ${formatDateDDMMYYYY(ev.ends)}` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
