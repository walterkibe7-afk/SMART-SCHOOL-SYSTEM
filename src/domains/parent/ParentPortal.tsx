import React, { useMemo, useState } from 'react';
import {
  formatDateDDMMYYYY,
  formatDateTimeEAT,
  formatKES,
  scoreToCBC,
  useSchool,
} from '../../data/schoolData';
import {
  Button,
  Modal,
  PageHeader,
  StatusLabel,
  inputClass,
} from '../../components/ui';

type Lang = 'en' | 'sw';

const COPY = {
  en: {
    title: 'Parent Portal',
    welcome: 'Welcome',
    children: 'Your children',
    classTeacher: 'Class teacher',
    fees: 'Fee Balance & Receipts',
    termFee: 'Term fee',
    paid: 'Paid',
    balance: 'Balance due',
    payBtn: 'Pay via M-Pesa (STK Demo)',
    cleared: 'Fees cleared for Term 3',
    receipts: 'Recent receipts',
    attendance: 'Attendance',
    presentLabel: 'Present',
    absentLabel: 'Absent',
    lateLabel: 'Late',
    results: 'Term 3 Results (CBC)',
    transport: 'Transport Route',
    bus: 'Bus',
    driver: 'Driver',
    amDep: 'Morning pick-up',
    pmDep: 'Evening drop-off',
    noTransport: 'Self drop-off / No bus route assigned.',
    notices: 'School Notices',
    paySuccess: 'Mock STK Push confirmed. Receipt',
  },
  sw: {
    title: 'Tovuti ya Mzazi',
    welcome: 'Karibu',
    children: 'Watoto wako',
    classTeacher: 'Mwalimu wa darasa',
    fees: 'Salio la Karo na Risiti',
    termFee: 'Karo ya muhula',
    paid: 'Imelipwa',
    balance: 'Salio lililobaki',
    payBtn: 'Lipa kupitia M-Pesa (Jaribio)',
    cleared: 'Karo ya Muhula wa 3 imekamilika',
    receipts: 'Risiti za hivi karibuni',
    attendance: 'Mahudhurio',
    presentLabel: 'Alihudhuria',
    absentLabel: 'Hakuwepo',
    lateLabel: 'Alichelewa',
    results: 'Matokeo ya Muhula wa 3 (CBC)',
    transport: 'Njia ya Basi la Shule',
    bus: 'Basi',
    driver: 'Dereva',
    amDep: 'Safari ya asubuhi',
    pmDep: 'Safari ya jioni',
    noTransport: 'Mzazi anamleta mwanafunzi mwenyewe.',
    notices: 'Matangazo ya Shule',
    paySuccess: 'Malipo ya M-Pesa yamekamilika (Jaribio). Risiti',
  },
};

export const ParentPortal: React.FC = () => {
  const { state, role, parentId, sendStkPushMock } = useSchool();
  // An Admin picks whose portal to preview; a parent only ever gets their own.
  const [previewId, setPreviewId] = useState('');
  const [lang, setLang] = useState<Lang>('en');
  const t = COPY[lang];

  const parent =
    role === 'Admin'
      ? state.guardians.find((g) => g.id === previewId) ?? state.guardians[0]
      : state.guardians.find((g) => g.id === parentId);
  const children = useMemo(
    () => state.students.filter((s) => parent && s.guardianIds.includes(parent.id)),
    [state.students, parent?.id],
  );

  const [selectedChildId, setSelectedChildId] = useState(children[0]?.id ?? '');
  const child = children.find((c) => c.id === selectedChildId) ?? children[0];

  const [payOpen, setPayOpen] = useState(false);
  const [payReceipt, setPayReceipt] = useState('');

  const preview = role === 'Admin' && state.guardians.length > 0 && (
    <select aria-label="Preview as parent" value={parent?.id} onChange={(e) => setPreviewId(e.target.value)} className={inputClass}>
      {state.guardians.map((g) => <option key={g.id} value={g.id}>Preview as {g.name}</option>)}
    </select>
  );

  if (!parent || !child) {
    return (
      <div className="max-w-3xl mx-auto space-y-4">
        {preview}
        <p className="text-sm text-slate-600">No children are linked to this account yet.</p>
      </div>
    );
  }

  const receipts = state.payments.filter((p) => p.matchedStudentId === child.id);
  const childMarks = state.examMarks.filter((m) => m.studentId === child.id);
  const route = state.routes.find((r) => r.id === child.transportRouteId);
  const bus = route ? state.buses.find((b) => b.id === route.assignedBusId) : null;

  // Attendance summary from submitted registers
  const attEntries = state.registerSubmissions
    .flatMap((sub) => sub.entries.map((e) => ({ ...e, date: sub.date, lesson: sub.lesson })))
    .filter((e) => e.admissionNumber === child.admissionNumber);

  const presentCount = attEntries.filter((e) => e.status === 'Present').length;
  const lateCount = attEntries.filter((e) => e.status === 'Late').length;
  const absentCount = attEntries.filter((e) => e.status === 'Absent').length;

  const handlePayDemo = () => {
    if (child.feeBalanceKES <= 0) return;
    const pay = sendStkPushMock(child.admissionNumber, parent.phone, child.feeBalanceKES);
    setPayReceipt(`${t.paySuccess}: ${pay.receiptCode} (${formatKES(pay.amountKES)})`);
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <PageHeader
        title={t.title}
        subtitle={`${t.welcome}, ${parent.name}`}
        domain="parent"
        action={
          <div className="inline-flex items-center p-1 bg-slate-200/80 rounded-lg">
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-3 py-1.5 min-h-[36px] text-[13px] font-semibold rounded-md cursor-pointer ${
                lang === 'en' ? 'bg-white text-[#0C1C33] shadow-xs' : 'text-slate-600'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setLang('sw')}
              className={`px-3 py-1.5 min-h-[36px] text-[13px] font-semibold rounded-md cursor-pointer ${
                lang === 'sw' ? 'bg-white text-[#0C1C33] shadow-xs' : 'text-slate-600'
              }`}
            >
              Kiswahili
            </button>
          </div>
        }
      />

      {preview}

      {/* Child Switcher */}
      <div className="space-y-2">
        <p className="text-[13px] font-medium text-slate-600">{t.children}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {children.map((ch) => {
            const active = ch.id === child.id;
            const teacher = state.streams.find((s) => s.grade === ch.grade && s.stream === ch.stream)?.classTeacherName;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => {
                  setSelectedChildId(ch.id);
                  setPayReceipt('');
                }}
                className={`text-left p-4 rounded-xl border min-h-[72px] transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#132A4A] text-white border-[#132A4A]'
                    : 'bg-white text-[#0C1C33] border-slate-200 hover:border-[#1B3A61]'
                }`}
              >
                <p className="text-base font-semibold">{ch.name}</p>
                <p className={`text-[13px] font-mono tabular-nums mt-0.5 ${active ? 'text-slate-200' : 'text-slate-600'}`}>
                  {ch.admissionNumber} · Grade {ch.grade} {ch.stream}
                  {teacher && <span className="block">{t.classTeacher}: {teacher}</span>}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Fees */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-[#0C1C33]">{t.fees}</h2>
          <span className="font-mono text-[12px] text-slate-500">Paybill 408210 · {child.admissionNumber}</span>
        </div>

        <div className="grid grid-cols-3 gap-3 text-center sm:text-left">
          <div className="p-3 bg-[#F6F7F9] rounded-lg">
            <p className="text-[12px] text-slate-500">{t.termFee}</p>
            <p className="font-mono tabular-nums font-semibold text-sm sm:text-base text-[#0C1C33] mt-0.5">
              {formatKES(child.termFeeKES)}
            </p>
          </div>
          <div className="p-3 bg-[#F6F7F9] rounded-lg">
            <p className="text-[12px] text-slate-500">{t.paid}</p>
            <p className="font-mono tabular-nums font-semibold text-sm sm:text-base text-[#15803D] mt-0.5">
              {formatKES(child.feePaidKES)}
            </p>
          </div>
          <div className="p-3 bg-[#F6F7F9] rounded-lg">
            <p className="text-[12px] text-slate-500">{t.balance}</p>
            <p className={`font-mono tabular-nums font-semibold text-sm sm:text-base mt-0.5 ${child.feeBalanceKES > 0 ? 'text-[#B45309]' : 'text-[#15803D]'}`}>
              {formatKES(child.feeBalanceKES)}
            </p>
          </div>
        </div>

        {/* The payment is a mock, so a parent must not be able to clear their own balance with it. */}
        {child.feeBalanceKES > 0 ? (
          role === 'Admin' && <Button variant="accent" className="w-full" onClick={() => setPayOpen(true)}>
            {t.payBtn} · {formatKES(child.feeBalanceKES)}
          </Button>
        ) : (
          <p className="text-sm font-medium text-[#15803D]">{t.cleared}</p>
        )}

        {payReceipt && (
          <div className="p-3 bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg text-sm font-medium text-[#15803D]">
            {payReceipt}
          </div>
        )}

        {receipts.length > 0 && (
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <p className="text-[12px] font-semibold text-slate-500">{t.receipts}</p>
            {receipts.map((r) => (
              <div key={r.id} className="flex items-center justify-between text-[13px] py-1">
                <div>
                  <span className="font-mono font-semibold text-[#132A4A]">{r.receiptCode}</span>
                  <span className="text-slate-500 ml-2 font-mono text-[12px]">{formatDateTimeEAT(r.paidAt)}</span>
                </div>
                <span className="font-mono tabular-nums font-semibold text-[#0C1C33]">{formatKES(r.amountKES)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Attendance */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h2 className="text-base font-semibold text-[#0C1C33]">{t.attendance}</h2>
        <div className="grid grid-cols-3 gap-3">
          <div className="p-3 bg-[#F0FDF4] rounded-lg">
            <p className="text-[12px] text-[#166534]">{t.presentLabel}</p>
            <p className="font-mono text-xl font-semibold text-[#15803D] mt-0.5">{presentCount}</p>
          </div>
          <div className="p-3 bg-[#FFFBEB] rounded-lg">
            <p className="text-[12px] text-[#92400E]">{t.lateLabel}</p>
            <p className="font-mono text-xl font-semibold text-[#B45309] mt-0.5">{lateCount}</p>
          </div>
          <div className="p-3 bg-[#FEF2F2] rounded-lg">
            <p className="text-[12px] text-[#991B1B]">{t.absentLabel}</p>
            <p className="font-mono text-xl font-semibold text-[#B91C1C] mt-0.5">{absentCount}</p>
          </div>
        </div>
      </section>

      {/* Results */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h2 className="text-base font-semibold text-[#0C1C33]">{t.results}</h2>
        <div className="divide-y divide-slate-100">
          {childMarks.map((mk) => (
            <div key={mk.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
              <span className="font-medium text-[#0C1C33]">{mk.subject}</span>
              <div className="text-right">
                <span className="font-mono tabular-nums font-semibold mr-3">{mk.score ?? '—'}%</span>
                <StatusLabel severity={mk.score !== null && mk.score >= 65 ? 'green' : 'amber'}>
                  {scoreToCBC(mk.score)}
                </StatusLabel>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Transport */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
        <h2 className="text-base font-semibold text-[#0C1C33]">{t.transport}</h2>
        {route && bus ? (
          <div className="text-sm space-y-1.5">
            <p className="font-semibold text-[#132A4A]">{route.name}</p>
            <p className="text-slate-600">{route.stops.join(' → ')}</p>
            <div className="pt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] font-mono tabular-nums text-slate-700">
              <span>{t.bus}: {bus.regNumber}</span>
              <span>{t.amDep}: {route.morningDeparture} EAT</span>
              <span>{t.pmDep}: {route.eveningDeparture} EAT</span>
            </div>
            <p className="text-[13px] text-slate-600">{t.driver}: {bus.driverName} ({bus.driverPhone})</p>
          </div>
        ) : (
          <p className="text-sm text-slate-600">{t.noTransport}</p>
        )}
      </section>

      {/* Notices */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-[#0C1C33]">{t.notices}</h2>
        </div>
        <div className="divide-y divide-slate-100">
          {state.notices.map((n) => (
            <div key={n.id} className="p-5">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#0C1C33]">
                  {lang === 'en' ? n.titleEn : n.titleSw}
                </h3>
                <span className="font-mono tabular-nums text-[12px] text-slate-500 shrink-0">
                  {formatDateDDMMYYYY(n.date)}
                </span>
              </div>
              <p className="text-[13px] text-slate-600 mt-1 leading-relaxed">
                {lang === 'en' ? n.bodyEn : n.bodySw}
              </p>
            </div>
          ))}
        </div>
      </section>

      <Modal open={payOpen} onClose={() => setPayOpen(false)} title={t.payBtn}>
        <div className="space-y-4 text-sm">
          <p className="text-slate-600">
            {lang === 'en'
              ? `Confirm simulated M-Pesa STK Push of ${formatKES(child.feeBalanceKES)} to ${parent.phone} for ${child.name} (${child.admissionNumber}).`
              : `Thibitisha malipo ya majaribio ya M-Pesa ya ${formatKES(child.feeBalanceKES)} kwa namba ${parent.phone} kwa ${child.name} (${child.admissionNumber}).`}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPayOpen(false)}>Cancel</Button>
            <Button
              variant="accent"
              onClick={() => {
                handlePayDemo();
                setPayOpen(false);
              }}
            >
              Confirm
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
