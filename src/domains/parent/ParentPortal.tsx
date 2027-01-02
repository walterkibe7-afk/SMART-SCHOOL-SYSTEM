// What a parent sees about each of their children. The server sends only their own children's records.
import React, { useEffect, useState } from 'react';
import {
  BusTrip,
  formatDateDDMMYYYY,
  formatDateTimeEAT,
  formatKES,
  formatTimeEAT,
  pinOf,
  stopOf,
  useSchool,
} from '../../data/schoolData';
import { Button, PageHeader, StatusLabel, inputClass } from '../../components/ui';
import { MARK_FILL } from '../teachers/schoolDay';
import { CalendarList, comingUp } from '../calendar/CalendarList';
import { ReportCard } from '../exams/ReportCard';
import { FeeStatementModal } from '../finance/FeeStatementModal';
import { TermNewsletterModal } from '../finance/TermNewsletterModal';
import { TransportRequest } from './TransportRequest';
import { BusPosition, useBusPositions } from '../../data/busPositions';
import { LiveBus } from '../../components/ui/MapPin';

const t = {
  title: 'Parent Portal', welcome: 'Welcome', classTeacher: 'Class teacher', none: 'Not assigned yet',
  noChildren: 'No children are linked to this account yet. Ask the school office to link them.',
  attendance: 'Attendance', today: 'Today', noneToday: 'No register has been taken today yet.', earlier: 'Earlier days',
  Present: 'Present', Late: 'Late', Absent: 'Absent', lessons: 'lessons',
  transport: 'School transport', noTransport: 'Your child does not use school transport.',
  noTrip: 'No trip has started yet today.', Morning: 'Morning, to school', Evening: 'Evening, to home',
  Waiting: 'Waiting for the bus', boarded: 'On the bus', school: 'Arrived at school', home: 'Dropped off', notRiding: 'Did not ride',
  stop: 'Area', eveningStop: 'evening', noStop: 'not chosen yet', pickup: 'Pick-up point',
  bus: 'Bus', driver: 'Driver', leaves: 'Leaves at', refreshes: 'This updates by itself.',
  fees: 'Fees', termFee: 'Term fee', busFee: 'Transport', forward: 'From last term', paid: 'Paid', balance: 'Balance', cleared: 'Fees are fully paid.',
  howToPay: 'Pay through the school office. Your balance changes once the payment is recorded.', receipts: 'Payments received',
  results: 'Report card', noResults: 'No results have been published yet.', upcoming: 'Coming up',
  note: 'Note to the class teacher', noteHint: 'Only the class teacher can read this.', send: 'Send note', sent: 'Sent.',
  noTeacher: 'This class has no class teacher yet, so notes cannot be sent.', yourNotes: 'Your notes', seen: 'Read', unseen: 'Not read yet',
  notices: 'School notices', year: 'School calendar',
};

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
    <h2 className="text-base font-semibold text-[#0C1C33]">{title}</h2>
    {children}
  </section>
);

const Badge: React.FC<{ mark: keyof typeof MARK_FILL }> = ({ mark }) => (
  <span className={`px-2.5 py-1 rounded-md border text-[12px] font-semibold ${MARK_FILL[mark]}`}>{t[mark]}</span>
);

/** Whether the child is still to be picked up or on the bus, which is when it can be followed. */
const following = (trip: BusTrip, childId: string) =>
  !trip.endedAt && trip.pupils.some((p) => p.studentId === childId && (p.status === 'Waiting' || p.status === 'On bus'));

/** The steps of one trip, with the time each was reached, and the bus while it is on its way. */
const Ride: React.FC<{ trip: BusTrip; childId: string; position: BusPosition | undefined }> = ({ trip, childId, position }) => {
  const { state } = useSchool();
  const ride = trip.pupils.find((p) => p.studentId === childId);
  if (!ride) return null;
  const stop = stopOf(state.students.find((s) => s.id === childId), state.routes, trip.shift);
  const pin = stop && pinOf(stop);
  const steps = [
    { label: t.Waiting, at: trip.startedAt, done: true },
    { label: t.boarded, at: ride.boardedAt, done: Boolean(ride.boardedAt) },
    { label: trip.shift === 'Morning' ? t.school : t.home, at: ride.droppedAt, done: Boolean(ride.droppedAt) },
  ];
  return (
    <div className="p-4 bg-[#F6F7F9] rounded-lg">
      <p className="text-sm font-semibold text-[#0C1C33]">{t[trip.shift]}</p>
      {ride.status === 'Not riding' ? (
        <p className="mt-2 text-sm font-medium text-[#B45309]">{t.notRiding}</p>
      ) : (
        <ol className="mt-3 space-y-2">
          {steps.map((s) => (
            <li key={s.label} className="flex items-center gap-3 text-sm">
              <span aria-hidden="true" className={`w-3 h-3 rounded-full border-2 shrink-0 ${s.done ? 'bg-[#15803D] border-[#15803D]' : 'border-slate-300'}`} />
              <span className={`flex-1 ${s.done ? 'font-medium text-[#0C1C33]' : 'text-slate-500'}`}>{s.label}</span>
              {s.done && s.at && <span className="font-mono tabular-nums text-[13px] text-slate-600">{formatTimeEAT(s.at)}</span>}
            </li>
          ))}
        </ol>
      )}
      {following(trip, childId) && (
        <div className="mt-4">
          <LiveBus position={position} places={pin ? [pin] : []} />
        </div>
      )}
    </div>
  );
};

const NoteForm: React.FC<{ studentId: string }> = ({ studentId }) => {
  const { sendParentNote } = useSchool();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const res = await sendParentNote(studentId, body);
    setBusy(false);
    if (!res.ok) return setError(res.error ?? '');
    setBody('');
    setSent(true);
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <textarea
        aria-label={t.note}
        rows={3}
        maxLength={1000}
        required
        value={body}
        onChange={(e) => { setBody(e.target.value); setSent(false); }}
        className={inputClass}
      />
      <p className="text-[12px] text-slate-500">{t.noteHint}</p>
      {error && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{error}</p>}
      {sent && <p role="status" className="text-sm font-medium text-[#15803D]">{t.sent}</p>}
      <Button type="submit" disabled={busy || !body.trim()}>{t.send}</Button>
    </form>
  );
};

export const ParentPortal: React.FC = () => {
  const { state, role, parentId, today, userName, reload } = useSchool();
  // An Admin picks whose portal to preview; a parent only ever gets their own.
  const [previewId, setPreviewId] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [statementOpen, setStatementOpen] = useState(false);
  const [newsletterOpen, setNewsletterOpen] = useState(false);

  // Keeps the bus and the registers current while the page is open.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) void reload();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [reload]);

  const preview = role === 'Admin';
  const parent = preview
    ? state.guardians.find((g) => g.id === previewId) ?? state.guardians[0]
    : state.guardians.find((g) => g.id === parentId);
  // The server has already kept only a parent's own children.
  const children = preview ? state.students.filter((s) => parent && s.guardianIds.includes(parent.id)) : state.students;
  const child = children.find((c) => c.id === selectedId) ?? children[0];

  const onTheWay = state.trips.some((x) => x.date === today && child && following(x, child.id));
  const positions = useBusPositions(onTheWay);

  const picker = preview && state.guardians.length > 0 && (
    <select aria-label="Preview as parent" value={parent?.id} onChange={(e) => setPreviewId(e.target.value)} className={inputClass}>
      {state.guardians.map((g) => <option key={g.id} value={g.id}>Preview as {g.name}</option>)}
    </select>
  );

  if (!child) {
    return (
      <div className="max-w-3xl mx-auto space-y-4">
        {picker}
        <p className="text-sm text-slate-600">{t.noChildren}</p>
      </div>
    );
  }

  const teacherOf = (c: typeof child) => state.streams.find((s) => s.grade === c.grade && s.stream === c.stream)?.classTeacherName;
  const lessons = state.registerSubmissions
    .flatMap((r) => r.entries.filter((e) => e.studentId === child.id).map((e) => ({ id: r.id, date: r.date, period: r.period, subject: r.subject, status: e.status })))
    .sort((a, b) => a.period.localeCompare(b.period));
  const todays = lessons.filter((l) => l.date === today);
  const days = [...new Set(lessons.filter((l) => l.date !== today).map((l) => l.date))].sort().reverse().slice(0, 10);

  const route = state.routes.find((r) => r.id === child.transportRouteId);
  const bus = state.buses.find((b) => b.id === route?.assignedBusId);
  const trips = state.trips.filter((x) => x.date === today && x.pupils.some((p) => p.studentId === child.id));

  const receipts = state.payments.filter((p) => p.matchedStudentId === child.id);
  const upcoming = state.examEvents
    .filter((e) => e.status === 'Scheduled' && e.grade === child.grade && (!e.stream || e.stream === child.stream))
    .sort((a, b) => a.date.localeCompare(b.date));
  const notes = state.parentNotes.filter((n) => n.studentId === child.id);

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <PageHeader
        title={t.title}
        subtitle={`${t.welcome}, ${parent?.name ?? userName}`}
        domain="parent"
      />
      {picker}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {children.map((c) => {
          const active = c.id === child.id;
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={active}
              onClick={() => setSelectedId(c.id)}
              className={`text-left p-4 rounded-xl border cursor-pointer transition-colors ${active ? 'bg-[#132A4A] text-white border-[#132A4A]' : 'bg-white text-[#0C1C33] border-slate-200 hover:border-[#1B3A61]'}`}
            >
              <span className="block text-base font-semibold">{c.name}</span>
              <span className={`block text-[13px] mt-0.5 ${active ? 'text-slate-200' : 'text-slate-600'}`}>
                {c.admissionNumber} · Grade {c.grade} {c.stream}
              </span>
              <span className={`block text-[13px] ${active ? 'text-slate-200' : 'text-slate-600'}`}>
                {t.classTeacher}: {teacherOf(c) || t.none}
              </span>
              <span className="block mt-2 text-sm font-semibold">{t.balance}: {formatKES(c.feeBalanceKES)}</span>
            </button>
          );
        })}
      </div>

      <Section title={t.attendance}>
        <h3 className="text-[13px] font-semibold text-slate-600">{t.today}, {formatDateDDMMYYYY(today)}</h3>
        {todays.length === 0 && <p className="text-sm text-slate-600">{t.noneToday}</p>}
        <ul className="divide-y divide-slate-100">
          {todays.map((l) => (
            <li key={l.id} className="py-2 flex items-center justify-between gap-3 text-sm">
              <span><span className="font-mono mr-3">{l.period}</span>{l.subject}</span>
              <Badge mark={l.status} />
            </li>
          ))}
        </ul>
        {days.length > 0 && <h3 className="pt-2 text-[13px] font-semibold text-slate-600">{t.earlier}</h3>}
        {days.map((day) => {
          const list = lessons.filter((l) => l.date === day);
          return (
            <details key={day} className="border border-slate-200 rounded-lg">
              <summary className="p-3 cursor-pointer text-sm">
                <span className="font-medium text-[#0C1C33]">{formatDateDDMMYYYY(day)}</span>
                <span className="ml-2 text-slate-600">
                  {(['Present', 'Late', 'Absent'] as const)
                    .map((m) => [m, list.filter((l) => l.status === m).length] as const)
                    .filter(([, n]) => n > 0)
                    .map(([m, n]) => `${t[m]} ${n}`)
                    .join(', ')}
                </span>
              </summary>
              <ul className="px-3 pb-2 divide-y divide-slate-100">
                {list.map((l) => (
                  <li key={l.id} className="py-2 flex items-center justify-between gap-3 text-sm">
                    <span><span className="font-mono mr-3">{l.period}</span>{l.subject}</span>
                    <Badge mark={l.status} />
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </Section>

      <Section title={t.transport}>
        {!route && trips.length === 0 ? (
          <p className="text-sm text-slate-600">{t.noTransport}</p>
        ) : (
          <>
            {route && (
              <div className="text-sm text-slate-700 space-y-1">
                <p className="font-semibold text-[#132A4A]">{route.name}</p>
                <p>
                  {t.stop}: {stopOf(child, state.routes, 'Morning')?.name ?? t.noStop}
                  {child.eveningStopId && ` · ${t.eveningStop}: ${stopOf(child, state.routes, 'Evening')?.name}`}
                </p>
                {child.home && <p>{t.pickup}: {child.home.landmark}</p>}
                <p>{t.leaves}: {route.morningDeparture} / {route.eveningDeparture}</p>
                {bus && <p>{t.bus}: {bus.regNumber} · {t.driver}: {bus.driverName} (<a className="underline" href={`tel:${bus.driverPhone}`}>{bus.driverPhone}</a>)</p>}
              </div>
            )}
            {trips.length === 0 && <p className="text-sm text-slate-600">{t.noTrip}</p>}
            {trips.map((x) => <Ride key={x.id} trip={x} childId={child.id} position={positions.find((p) => p.tripId === x.id)} />)}
            <p className="text-[12px] text-slate-500">{t.refreshes}</p>
          </>
        )}
        {!preview && <TransportRequest key={child.id} child={child} family={children} />}
      </Section>

      <Section title={t.fees}>
        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            ...(child.broughtForwardKES ? [[t.forward, child.broughtForwardKES, child.broughtForwardKES < 0 ? 'text-[#15803D]' : 'text-[#0C1C33]'] as const] : []),
            [t.termFee, child.termFeeKES, 'text-[#0C1C33]'],
            ...(child.transportFeeKES ? [[t.busFee, child.transportFeeKES, 'text-[#0C1C33]'] as const] : []),
            ...((child.penaltiesKES ?? 0) > 0 ? [['Penalties', child.penaltiesKES, 'text-[#B45309]'] as const] : []),
            [t.paid, child.feePaidKES, 'text-[#15803D]'],
            [
              (child.creditKES ?? 0) > 0 ? 'Credit C/F' : t.balance,
              (child.creditKES ?? 0) > 0 ? child.creditKES : child.feeBalanceKES,
              (child.creditKES ?? 0) > 0 || child.feeBalanceKES === 0 ? 'text-[#15803D]' : 'text-[#B45309]',
            ],
          ].map(([label, amount, colour]) => (
            <div key={label} className="p-3 bg-[#F6F7F9] rounded-lg">
              <dt className="text-[12px] text-slate-500">{label}</dt>
              <dd className={`font-mono tabular-nums font-semibold ${colour}`}>{formatKES(Number(amount))}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-slate-600">{child.feeBalanceKES > 0 ? t.howToPay : t.cleared}</p>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => setStatementOpen(true)}>Print Fee Statement</Button>
            <Button size="sm" variant="secondary" onClick={() => setNewsletterOpen(true)}>Term Closing Newsletter</Button>
          </div>
        </div>
        {receipts.length > 0 && <h3 className="pt-2 text-[13px] font-semibold text-slate-600">{t.receipts}</h3>}
        <ul className="divide-y divide-slate-100">
          {receipts.map((r) => (
            <li key={r.id} className="py-2 flex items-center justify-between gap-3 text-[13px]">
              <span><span className="font-mono font-semibold">{r.receiptCode}</span> <span className="text-slate-600">{formatDateTimeEAT(r.paidAt)}</span></span>
              <span className="font-mono tabular-nums font-semibold">{formatKES(r.amountKES)}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title={t.results}>
        <ReportCard key={child.id} student={child} releasedOnly emptyText={t.noResults} />
        {upcoming.length > 0 && <h3 className="pt-2 text-[13px] font-semibold text-slate-600">{t.upcoming}</h3>}
        <ul className="divide-y divide-slate-100 text-sm">
          {upcoming.map((e) => (
            <li key={e.id} className="py-2">{e.kind}: {e.name}, {e.subject} · {formatDateDDMMYYYY(e.date)} {e.time}</li>
          ))}
        </ul>
      </Section>

      {comingUp(state.calendar, today).length > 0 && (
        <Section title={t.year}>
          <CalendarList entries={comingUp(state.calendar, today)} />
        </Section>
      )}

      {!preview && (
        <Section title={t.note}>
          {teacherOf(child) ? <NoteForm key={child.id} studentId={child.id} /> : <p className="text-sm text-slate-600">{t.noTeacher}</p>}
          {notes.length > 0 && <h3 className="pt-2 text-[13px] font-semibold text-slate-600">{t.yourNotes}</h3>}
          <ul className="divide-y divide-slate-100">
            {notes.map((n) => (
              <li key={n.id} className="py-3">
                <p className="text-sm text-[#0C1C33] whitespace-pre-wrap break-words">{n.body}</p>
                <p className="mt-1 text-[12px] text-slate-500">
                  {n.guardianName} → {n.teacherName} · {formatDateTimeEAT(n.sentAt)} · {n.readAt ? t.seen : t.unseen}
                </p>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {state.notices.length > 0 && (
        <Section title={t.notices}>
          <ul className="divide-y divide-slate-100">
            {state.notices.map((n) => (
              <li key={n.id} className="py-3">
                <p className="text-sm font-semibold text-[#0C1C33]">{n.titleEn}</p>
                <p className="text-[12px] text-slate-500">{formatDateDDMMYYYY(n.date)}</p>
                <p className="mt-1 text-sm text-slate-600">{n.bodyEn}</p>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <FeeStatementModal student={statementOpen ? child : null} onClose={() => setStatementOpen(false)} />
      <TermNewsletterModal student={newsletterOpen ? child : null} onClose={() => setNewsletterOpen(false)} />
    </div>
  );
};
