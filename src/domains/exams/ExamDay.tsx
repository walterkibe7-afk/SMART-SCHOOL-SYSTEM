// Today's papers and those still waiting for marks. A teacher sees the ones they mark or
// supervise; the exams office sees all of them and picks the supervisors.
import React, { useState } from 'react';
import { ExamEvent, formatDateDDMMYYYY, useSchool } from '../../data/schoolData';
import { Button, StatusLabel } from '../../components/ui';
import { PaperSheet, useMyPart, useProgress } from './PaperSheet';

const Paper: React.FC<{ exam: ExamEvent }> = ({ exam }) => {
  const { state, today, setSupervisor } = useSchool();
  const { subjectTeacher, teaches, supervises, office } = useMyPart(exam);
  const { pupils, done } = useProgress(exam);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');

  const action = !exam.started ? 'View pupils' : exam.submittedAt ? 'View' : teaches ? 'Enter marks' : supervises ? 'Record absences' : 'Open';

  return (
    <li className="p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[#0C1C33]">
            {exam.subject} · Grade {exam.grade} {exam.stream}
          </p>
          <p className="text-[13px] text-slate-600">
            <span className="font-mono">{exam.date === today ? exam.time : `${formatDateDDMMYYYY(exam.date)} ${exam.time}`}</span>
            {' · '}{exam.name}{exam.venue && ` · ${exam.venue}`}
          </p>
          <p className="text-[13px] text-slate-600">
            {teaches ? 'You mark this paper. ' : office ? `Marks: ${subjectTeacher?.teacherName ?? 'no subject teacher'}. ` : ''}
            {supervises ? 'You supervise it.' : !office && exam.supervisorName ? `Supervisor: ${exam.supervisorName}.` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {office && (
            <select
              aria-label={`Supervisor of ${exam.subject}, Grade ${exam.grade} ${exam.stream}`}
              value={exam.supervisorId}
              onChange={async (e) => setError((await setSupervisor(exam.id, e.target.value)).error ?? '')}
              className="min-h-[40px] px-2 bg-white border border-slate-300 rounded-lg text-[13px]"
            >
              <option value="">No supervisor</option>
              {state.teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          )}
          <StatusLabel severity={exam.status === 'Marks Missing' || exam.status === 'Ready to submit' ? 'amber' : 'green'}>
            {exam.status !== 'Marks Missing' ? exam.status : office || teaches ? `${done} of ${pupils.length} done` : 'Started'}
          </StatusLabel>
          <Button size="sm" variant={teaches && exam.started && !exam.submittedAt ? 'primary' : 'secondary'} onClick={() => setOpen(!open)}>
            {open ? 'Close' : action}
          </Button>
        </div>
      </div>
      {error && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{error}</p>}
      {open && <PaperSheet exam={exam} />}
    </li>
  );
};

const List: React.FC<{ title: string; exams: ExamEvent[] }> = ({ title, exams }) => (
  <section className="bg-white border border-slate-200 rounded-xl">
    <h2 className="px-4 py-3 text-base font-semibold text-[#0C1C33] border-b border-slate-200">{title}</h2>
    <ul className="divide-y divide-slate-100">
      {exams.map((e) => <Paper key={e.id} exam={e} />)}
    </ul>
  </section>
);

export const ExamDay: React.FC<{ emptyText?: string }> = ({ emptyText }) => {
  const { state, today, role, activeTeacherId } = useSchool();
  const teaches = (e: ExamEvent) =>
    state.classSubjects.some(
      (x) => x.teacherId === activeTeacherId && x.grade === e.grade && x.stream === e.stream && x.subject.toLowerCase() === e.subject.toLowerCase(),
    );
  const order = (a: ExamEvent, b: ExamEvent) =>
    `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`) || a.grade - b.grade || a.stream.localeCompare(b.stream);

  const teacher = role === 'Teacher';
  const todays = state.examEvents
    .filter((e) => e.date === today && (!teacher || teaches(e) || e.supervisorId === activeTeacherId))
    .sort(order);
  // Earlier papers stay here until their marks are submitted.
  const waiting = state.examEvents.filter((e) => e.date < today && !e.submittedAt && (!teacher || teaches(e))).sort(order);

  if (todays.length === 0 && waiting.length === 0) {
    return emptyText ? <p className="text-sm text-slate-600">{emptyText}</p> : null;
  }
  return (
    <div className="space-y-4">
      {todays.length > 0 && <List title={teacher ? 'Your exams today' : "Today's papers"} exams={todays} />}
      {waiting.length > 0 && <List title={teacher ? 'Marks you still have to submit' : 'Waiting for marks'} exams={waiting} />}
    </div>
  );
};
