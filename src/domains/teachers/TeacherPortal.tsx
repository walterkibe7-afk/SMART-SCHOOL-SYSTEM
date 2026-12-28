// A teacher's own page: today's lessons and class lists, the class they are in charge of
// with its attendance, other teachers' notes and parents' contacts, their timetable and leave.
import React, { useState } from 'react';
import { formatDateDDMMYYYY, formatDateTimeEAT, useSchool } from '../../data/schoolData';
import { RecordForm, toOptions } from '../../components/ui/RecordForm';
import { LeaveRequest } from '../../data/schoolData';
import { Button, PageHeader, SegmentedTabs, StatCard, StatusLabel } from '../../components/ui';
import { LessonRegister } from '../registration/LessonRegister';
import { TimetableGrid, codeFor } from './TimetableGrid';
import { MARK_FILL } from './schoolDay';
import { ExamDay } from '../exams/ExamDay';
import { ClassResults } from '../exams/ClassResults';

type Tab = 'today' | 'class' | 'results' | 'parents' | 'timetable' | 'leave';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const badge = 'inline-flex items-center justify-center w-7 h-7 rounded-md border text-[12px] font-bold no-underline';

const box = 'bg-white border border-slate-200 rounded-xl';

/** The date itself on a school day, otherwise the Monday after. */
function schoolDayFrom(date: string) {
  const day = new Date(`${date}T12:00:00Z`);
  while (day.getUTCDay() === 0 || day.getUTCDay() === 6) day.setUTCDate(day.getUTCDate() + 1);
  return { date: day.toISOString().slice(0, 10), name: DAYS[day.getUTCDay()] };
}

export const TeacherPortal: React.FC = () => {
  const { state, today, activeTeacherId, userName, requestLeave, readParentNote } = useSchool();
  const [tab, setTab] = useState<Tab>('today');
  const me = state.teachers.find((t) => t.id === activeTeacherId);
  const myClass = state.streams.find((s) => s.classTeacherId !== '' && s.classTeacherId === activeTeacherId);
  const shown = schoolDayFrom(today);
  const isToday = shown.date === today;

  const pupilsOf = (grade: number, stream: string) =>
    state.students
      .filter((s) => s.grade === grade && s.stream === stream && s.status === 'Active')
      .sort((a, b) => a.name.localeCompare(b.name));

  if (!me) {
    return (
      <p className="text-sm text-slate-600">
        {userName}: no teacher record has your email or phone number. Ask an Admin to add you on the Teachers screen.
      </p>
    );
  }

  const myLessons = state.timetable
    .filter((l) => l.teacherId === me.id && l.day === shown.name)
    .sort((a, b) => a.period.localeCompare(b.period));
  // One class list per class, however many lessons they have with it
  const myClasses = [...new Map(myLessons.map((l) => [`${l.grade}-${l.stream}`, l])).values()];

  const inMyClass = (x: { grade: number; stream: string }) =>
    x.grade === myClass?.grade && x.stream === myClass?.stream;
  const classLessons = state.timetable
    .filter((l) => l.day === shown.name && inMyClass(l))
    .sort((a, b) => a.period.localeCompare(b.period));
  const classRegisters = state.registerSubmissions.filter(inMyClass);
  const todays = classRegisters.filter((r) => r.date === today);
  const registerAt = (period: string) => todays.find((r) => r.period === period);
  const pupils = myClass ? pupilsOf(myClass.grade, myClass.stream) : [];
  const marksOf = (studentId: string) =>
    todays.flatMap((r) => r.entries.filter((e) => e.studentId === studentId).map((e) => e.status));
  const away = pupils.filter((p) => marksOf(p.id).includes('Absent'));
  const late = pupils.filter((p) => marksOf(p.id).includes('Late'));
  const present = pupils.filter((p) => marksOf(p.id).length > 0 && marksOf(p.id).every((m) => m === 'Present'));
  const myLeave = state.leaveRequests.filter((l) => l.teacherId === me.id);
  const unread = state.parentNotes.filter((n) => !n.readAt).length;
  const notes = classRegisters.filter((r) => r.note).slice(0, 20);

  return (
    <div className="space-y-6">
      <PageHeader
        title={me.name}
        subtitle={myClass ? `Class teacher, Grade ${myClass.grade} ${myClass.stream}` : 'Subject teacher'}
        domain="teachers"
      />

      <SegmentedTabs
        tabs={[
          { id: 'today', label: 'Lessons' },
          ...(myClass ? [{ id: 'class', label: 'My class' }, { id: 'results', label: 'Results' }] : []),
          ...(myClass || state.parentNotes.length > 0 ? [{ id: 'parents', label: 'From parents', count: unread || undefined }] : []),
          { id: 'timetable', label: 'Timetable' },
          { id: 'leave', label: 'Leave', count: myLeave.filter((l) => l.status === 'Pending').length || undefined },
        ]}
        active={tab}
        onChange={(id) => setTab(id as Tab)}
      />

      {tab === 'today' && (
        <div className="space-y-4">
          <ExamDay />

          {isToday ? (
            <LessonRegister />
          ) : (
            <section className={`${box} p-5`}>
              <h2 className="text-base font-semibold text-[#0C1C33]">
                No school today. Next: {shown.name} {formatDateDDMMYYYY(shown.date)}
              </h2>
              <ul className="mt-2 divide-y divide-slate-100">
                {myLessons.map((l) => (
                  <li key={l.id} className="py-2 text-sm">
                    <span className="font-mono mr-2">{l.period}</span>
                    {l.subject} · Grade {l.grade} {l.stream}
                  </li>
                ))}
              </ul>
              {myLessons.length === 0 && <p className="text-sm text-slate-600">You have no lessons that day.</p>}
            </section>
          )}

          {myClasses.length > 0 && <h2 className="text-base font-semibold text-[#0C1C33]">Class lists</h2>}
          {myClasses.map((c) => {
            const list = pupilsOf(c.grade, c.stream);
            return (
              <details key={`${c.grade}-${c.stream}`} className={`${box} group`}>
                {/* The whole card opens the list, and says so */}
                <summary className="list-none cursor-pointer p-4 flex items-center justify-between gap-3 text-sm font-semibold text-[#0C1C33]">
                  <span>Grade {c.grade} {c.stream} · {list.length} pupils</span>
                  <span className="text-[13px] font-medium text-[#1B3A61] underline group-open:hidden">Show pupils</span>
                  <span className="hidden text-[13px] font-medium text-[#1B3A61] underline group-open:inline">Hide</span>
                </summary>
                <ol className="px-4 pb-3 divide-y divide-slate-100 text-sm">
                  {list.map((p, i) => (
                    <li key={p.id} className="py-1.5 flex gap-3">
                      <span className="w-6 text-right text-slate-500">{i + 1}.</span>
                      <span className="flex-1">
                        {p.name}
                        {/* The default text says nothing has been reviewed, so it is not a warning */}
                        {p.healthNote && p.healthNote !== 'Pending intake review' && (
                          <span className="block text-[12px] text-[#B91C1C]">Health: {p.healthNote}</span>
                        )}
                      </span>
                      <span className="font-mono text-[12px] text-slate-500">{p.admissionNumber}</span>
                    </li>
                  ))}
                </ol>
              </details>
            );
          })}
        </div>
      )}

      {tab === 'class' && myClass && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard label="Present at every lesson so far" value={String(present.length)} valueClass="text-[#15803D]" />
            <StatCard label="Late to a lesson" value={String(late.length)} severity="amber" />
            <StatCard label="Absent from a lesson" value={String(away.length)} severity="red" />
          </div>

          <section className={`${box} overflow-hidden`}>
            <h2 className="px-4 py-3 text-base font-semibold text-[#0C1C33] border-b border-slate-200">
              Attendance {isToday ? 'today' : `on ${shown.name}`}
              <span className="block text-[12px] font-normal text-slate-500">
                {isToday ? `${todays.length} of ${classLessons.length} registers taken` : 'No school today'}
              </span>
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px] border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[12px] text-slate-600">
                    <th className="text-left py-2 px-4">Pupil</th>
                    {classLessons.map((l) => (
                      <th key={l.id} className="py-2 px-2 whitespace-nowrap" title={`${l.subject}, ${l.teacherName}`}>
                        <span className="block font-mono">{l.period}</span>
                        {codeFor(l.subject)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pupils.map((p) => (
                    <tr key={p.id}>
                      <th scope="row" className="text-left font-medium py-2 px-4 whitespace-nowrap">{p.name}</th>
                      {classLessons.map((l) => {
                        const mark = registerAt(l.period)?.entries.find((e) => e.studentId === p.id)?.status;
                        return (
                          <td key={l.id} className="text-center py-2 px-2">
                            {mark ? (
                              <abbr title={mark} className={`${badge} ${MARK_FILL[mark]}`}>{mark[0]}</abbr>
                            ) : (
                              <span className="text-slate-300" aria-label="Not taken">·</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="px-4 py-2 text-[12px] text-slate-600 border-t border-slate-200 flex flex-wrap items-center gap-x-4 gap-y-2">
              {(['Present', 'Late', 'Absent'] as const).map((m) => (
                <span key={m} className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className={`${badge} ${MARK_FILL[m]}`}>{m[0]}</span>
                  {m}
                </span>
              ))}
              <span>· A dot means no register yet</span>
            </p>
          </section>

          <section className={`${box} p-4`}>
            <h2 className="text-base font-semibold text-[#0C1C33]">Parents and pupil notes</h2>
            <ul className="mt-1 divide-y divide-slate-100 text-sm">
              {pupils.map((p) => (
                <li key={p.id} className="py-2">
                  <p className="font-medium text-[#0C1C33]">{p.name}</p>
                  {state.guardians.filter((g) => p.guardianIds.includes(g.id)).map((g) => (
                    <p key={g.id} className="text-[13px] text-slate-600">
                      {g.name} ({g.relationship}) · <a className="font-mono underline" href={`tel:${g.phone}`}>{g.phone}</a>
                    </p>
                  ))}
                  <p className="text-[12px] text-slate-500">Health: {p.healthNote} · Discipline: {p.disciplineNote}</p>
                </li>
              ))}
            </ul>
          </section>

          <section className={`${box} p-4`}>
            <h2 className="text-base font-semibold text-[#0C1C33]">Notes from lessons</h2>
            {notes.length === 0 && <p className="mt-2 text-sm text-slate-600">No notes yet.</p>}
            <ul className="mt-1 divide-y divide-slate-100">
              {notes.map((r) => (
                <li key={r.id} className="py-3">
                  <p className="text-sm text-[#0C1C33]">{r.note}</p>
                  <p className="mt-1 text-[12px] text-slate-500 flex flex-wrap gap-2 items-center">
                    {r.teacherName} · {r.subject} · {formatDateDDMMYYYY(r.date)} {r.period}
                    {r.date === today && <StatusLabel severity="amber">Today</StatusLabel>}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {tab === 'results' && myClass && <ClassResults classKeys={[`${myClass.grade}-${myClass.stream}`]} />}

      {tab === 'parents' && (
        <section className={`${box} p-4`}>
          <h2 className="text-base font-semibold text-[#0C1C33]">Notes from parents</h2>
          <p className="text-[13px] text-slate-600">Sent to you as class teacher. No other staff can read them here.</p>
          {state.parentNotes.length === 0 && <p className="mt-3 text-sm text-slate-600">No notes yet.</p>}
          <ul className="mt-1 divide-y divide-slate-100">
            {state.parentNotes.map((n) => (
              <li key={n.id} className="py-3 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 basis-60">
                  <p className="text-sm font-semibold text-[#0C1C33]">{n.studentName}</p>
                  <p className="text-sm text-[#0C1C33] whitespace-pre-wrap break-words">{n.body}</p>
                  <p className="mt-1 text-[12px] text-slate-500">{n.guardianName} · {formatDateTimeEAT(n.sentAt)}</p>
                </div>
                {n.readAt ? (
                  <StatusLabel severity="green">Read</StatusLabel>
                ) : (
                  <Button size="sm" variant="secondary" onClick={() => readParentNote(n.id)}>Mark as read</Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {tab === 'timetable' && <TimetableGrid />}

      {tab === 'leave' && (
        <div className="space-y-4">
          <RecordForm
            button="Request leave"
            title="Request leave"
            variant="primary"
            fields={[
              { name: 'type', label: 'Leave type', type: 'select', options: toOptions(['Sick', 'Personal', 'Workshop', 'Compassionate']) },
              { name: 'startDate', label: 'Start date', type: 'date' },
              { name: 'endDate', label: 'End date', type: 'date' },
              { name: 'reason', label: 'Reason' },
            ]}
            onSave={(v) => {
              if (v.endDate < v.startDate) return 'The end date is before the start date.';
              requestLeave({
                teacherId: me.id, teacherName: me.name, type: v.type as LeaveRequest['type'],
                startDate: v.startDate, endDate: v.endDate, reason: v.reason,
              });
            }}
          />
          <div className={`${box} divide-y divide-slate-100`}>
            {myLeave.length === 0 && <p className="p-4 text-sm text-slate-600">No leave requests yet.</p>}
            {myLeave.map((l) => (
              <div key={l.id} className="p-4 flex items-center justify-between gap-3">
                <div className="text-sm">
                  <p className="font-semibold text-[#0C1C33]">{l.type} leave</p>
                  <p className="text-[13px] text-slate-600">
                    {formatDateDDMMYYYY(l.startDate)} – {formatDateDDMMYYYY(l.endDate)} · {l.reason}
                  </p>
                </div>
                <StatusLabel severity={l.status === 'Approved' ? 'green' : l.status === 'Rejected' ? 'red' : 'amber'}>
                  {l.status}
                </StatusLabel>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
