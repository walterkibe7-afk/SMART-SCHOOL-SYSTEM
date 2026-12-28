// One lesson's register on its own page: each pupil is marked present, late or absent.
import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { RegisterEntry, RegisterSubmission, TimetableSlot, formatDateDDMMYYYY, useSchool } from '../../data/schoolData';
import { Button, inputClass } from '../../components/ui';
import { MARK_FILL, lessonEnd } from '../teachers/schoolDay';

type Mark = RegisterEntry['status'];

const MARKS: Mark[] = ['Present', 'Late', 'Absent'];

const Form: React.FC<{ lesson: TimetableSlot; saved?: RegisterSubmission; back: string }> = ({ lesson, saved, back }) => {
  const { state, submitClassRegister, changeRegister } = useSchool();
  const navigate = useNavigate();
  const [marks, setMarks] = useState<Record<string, Mark>>(() =>
    Object.fromEntries(saved?.entries.map((e) => [e.studentId, e.status]) ?? []),
  );
  const [note, setNote] = useState(saved?.note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Once taken, only the pupils on the register can be changed.
  const pupils = state.students
    .filter((s) => saved
      ? saved.entries.some((e) => e.studentId === s.id)
      : s.grade === lesson.grade && s.stream === lesson.stream && s.status === 'Active')
    .sort((a, b) => a.admissionNumber.localeCompare(b.admissionNumber));
  const count = (mark: Mark) => pupils.filter((p) => marks[p.id] === mark).length;
  const unmarked = pupils.filter((p) => !marks[p.id]).length;

  const submit = async () => {
    const ids = (mark: Mark) => pupils.filter((p) => marks[p.id] === mark).map((p) => p.id);
    setBusy(true);
    setError('');
    const res = saved
      ? await changeRegister(saved.id, saved.entries.map((e) => ({ ...e, status: marks[e.studentId] ?? e.status })), '', note)
      : await submitClassRegister(lesson.id, ids('Present'), ids('Late'), note);
    setBusy(false);
    if (!res.ok) return setError(res.error ?? 'Could not save.');
    const done = `Register ${saved ? 'updated' : 'submitted'}: ${lesson.subject}, Grade ${lesson.grade} ${lesson.stream}.`;
    navigate(back, { state: { done } });
  };

  if (pupils.length === 0) return <p className="text-sm text-slate-600">This class has no active pupils yet.</p>;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
      <Button
        size="sm"
        variant="secondary"
        onClick={() => setMarks((m) => ({ ...Object.fromEntries(pupils.map((p) => [p.id, 'Present' as Mark])), ...m }))}
        disabled={unmarked === 0}
      >
        Mark the rest present
      </Button>

      <ul className="divide-y divide-slate-100">
        {pupils.map((p) => (
          <li key={p.id} className="py-3 flex flex-col sm:flex-row sm:items-center gap-2">
            <p className="flex-1 min-w-0 text-[15px] font-medium text-[#0C1C33]">
              {p.name}
              <span className="ml-2 font-mono text-[12px] font-normal text-slate-500">{p.admissionNumber}</span>
            </p>
            <div role="group" aria-label={p.name} className="grid grid-cols-3 gap-2 sm:w-72">
              {MARKS.map((mark) => (
                <button
                  key={mark}
                  type="button"
                  aria-pressed={marks[p.id] === mark}
                  onClick={() => setMarks((m) => ({ ...m, [p.id]: mark }))}
                  className={`min-h-[44px] rounded-lg border text-[13px] font-semibold cursor-pointer ${
                    marks[p.id] === mark ? MARK_FILL[mark] : 'border-slate-300 bg-white text-slate-600'
                  }`}
                >
                  {mark}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>

      <label className="block">
        <span className="text-[13px] font-medium text-slate-700">Note for the class teacher (optional)</span>
        <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
      </label>
      {error && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{error}</p>}
      <p className="text-[13px] font-mono text-slate-600">
        Present {count('Present')} · Late {count('Late')} · Absent {count('Absent')}
        {unmarked > 0 && ` · Not marked ${unmarked}`}
      </p>
      <Button className="w-full sm:w-auto" onClick={() => void submit()} disabled={busy || unmarked > 0}>
        {saved ? 'Save changes' : 'Submit register'}
      </Button>
    </div>
  );
};

export const RegisterPage: React.FC = () => {
  const { lessonId } = useParams();
  const { state, role, today, schoolTime, activeTeacherId } = useSchool();
  const back = role === 'Teacher' ? '/portal' : '/registration';
  const day = new Date(`${today}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
  const lesson = state.timetable.find(
    (l) => l.id === lessonId && l.day === day && (role !== 'Teacher' || l.teacherId === activeTeacherId),
  );
  const saved = lesson && state.registerSubmissions.find(
    (r) => r.date === today && r.period === lesson.period && r.grade === lesson.grade && r.stream === lesson.stream,
  );
  const closed =
    lesson && role === 'Teacher' && (schoolTime < lesson.period
      ? `This register opens at ${lesson.period}.`
      : schoolTime >= lessonEnd(lesson.period) && `This register closed at ${lessonEnd(lesson.period)}. Ask an Admin.`);

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <Link to={back} className="inline-flex items-center gap-2 min-h-[44px] text-sm font-medium text-[#1B3A61]">
        <ArrowLeft className="w-4 h-4" />
        Back to lessons
      </Link>
      {lesson && (
        <div>
          <h1 className="text-2xl font-semibold text-[#0C1C33]">{lesson.subject} · Grade {lesson.grade} {lesson.stream}</h1>
          <p className="text-[13px] text-slate-600">{day} {formatDateDDMMYYYY(today)} · {lesson.period}–{lessonEnd(lesson.period)}</p>
        </div>
      )}
      {!lesson ? (
        <p className="text-sm text-slate-600">There is no such lesson today.</p>
      ) : closed ? (
        <p className="text-sm text-slate-600">{closed}</p>
      ) : (
        <Form key={lesson.id} lesson={lesson} saved={saved} back={back} />
      )}
    </div>
  );
};
