// Take a register from the timetable: open today's lesson, tick who is in the room.
import React, { useState } from 'react';
import { formatDateDDMMYYYY, useSchool } from '../../data/schoolData';
import { Button, StatusLabel, inputClass } from '../../components/ui';
import { lessonEnd } from '../teachers/schoolDay';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const LessonRegister: React.FC = () => {
  const { state, role, today, schoolTime, activeTeacherId, submitClassRegister } = useSchool();
  const { changeRegister } = useSchool();
  const day = DAYS[new Date(`${today}T12:00:00Z`).getUTCDay()];
  const lessons = state.timetable.filter(
    (l) => l.day === day && (role !== 'Teacher' || l.teacherId === activeTeacherId),
  );

  const [openId, setOpenId] = useState('');
  const [present, setPresent] = useState<string[]>([]);
  const [late, setLate] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const lesson = lessons.find((l) => l.id === openId);
  const taken = (l: (typeof lessons)[number]) =>
    state.registerSubmissions.find(
      (r) => r.date === today && r.period === l.period && r.grade === l.grade && r.stream === l.stream,
    );
  const saved = lesson && taken(lesson);
  // Once taken, only the pupils on the register can be changed.
  const pupils = lesson
    ? state.students
        .filter((s) => saved
          ? saved.entries.some((e) => e.studentId === s.id)
          : s.grade === lesson.grade && s.stream === lesson.stream && s.status === 'Active')
        .sort((a, b) => a.admissionNumber.localeCompare(b.admissionNumber))
    : [];

  const open = (id: string) => {
    const found = lessons.find((l) => l.id === id);
    const before = found && taken(found);
    const marked = (mark: string) => before?.entries.filter((e) => e.status === mark).map((e) => e.studentId) ?? [];
    setOpenId(id);
    setPresent(marked('Present'));
    setLate(marked('Late'));
    setNote(before?.note ?? '');
    setMessage(null);
  };

  // A pupil is present, late or neither, never two at once.
  const mark = (id: string, list: 'present' | 'late', on: boolean) => {
    setPresent((p) => [...p.filter((x) => x !== id), ...(on && list === 'present' ? [id] : [])]);
    setLate((l) => [...l.filter((x) => x !== id), ...(on && list === 'late' ? [id] : [])]);
  };

  const submit = async () => {
    if (!lesson) return;
    const absent = pupils.length - present.length - late.length;
    if (absent === pupils.length && !window.confirm('Nobody is ticked. Record the whole class as absent?')) return;
    setBusy(true);
    const res = saved
      ? await changeRegister(saved.id, saved.entries.map((e) => ({
          ...e,
          status: present.includes(e.studentId) ? 'Present' : late.includes(e.studentId) ? 'Late' : 'Absent',
        })), '', note)
      : await submitClassRegister(lesson.id, present, late, note);
    setBusy(false);
    if (res.ok) {
      setOpenId('');
      setMessage({ ok: true, text: `Register ${saved ? 'updated' : 'submitted'}: ${lesson.subject}, Grade ${lesson.grade} ${lesson.stream}.` });
    } else {
      setMessage({ ok: false, text: res.error ?? 'Could not submit.' });
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div>
        <h3 className="text-base font-semibold text-[#0C1C33]">
          {role === 'Teacher' ? 'Your lessons today' : "Today's lessons"}
        </h3>
        <p className="text-[13px] text-slate-500 mt-0.5">{day} {formatDateDDMMYYYY(today)}</p>
      </div>

      {message && (
        <p role="status" className={`text-sm font-medium ${message.ok ? 'text-[#15803D]' : 'text-[#B91C1C]'}`}>
          {message.text}
        </p>
      )}

      {lessons.length === 0 && (
        <p className="text-sm text-slate-600">
          {role === 'Teacher' && !activeTeacherId
            ? 'No teacher record has your email or phone number. Ask an Admin to add you on the Teachers screen.'
            : `There are no lessons on the timetable for ${day}.`}
        </p>
      )}

      <div className="divide-y divide-slate-100">
        {lessons.map((l) => (
          <div key={l.id} className="py-3 flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-[#0C1C33]">
              <span className="font-mono mr-2">{l.period}</span>
              {l.subject} · Grade {l.grade} {l.stream}
            </p>
            {taken(l) ? (
              <div className="flex items-center gap-3">
                <StatusLabel severity="green">Register taken</StatusLabel>
                {(role === 'Admin' ||
                  (taken(l)!.teacherId === activeTeacherId && schoolTime >= l.period && schoolTime < lessonEnd(l.period))) && (
                  <Button size="sm" variant={l.id === openId ? 'primary' : 'secondary'} onClick={() => open(l.id)}>Edit</Button>
                )}
              </div>
            ) : role === 'Teacher' && schoolTime < l.period ? (
              <span className="text-[13px] text-slate-500">Opens at {l.period}</span>
            ) : role === 'Teacher' && schoolTime >= lessonEnd(l.period) ? (
              <span className="text-[13px] text-slate-500">Closed at {lessonEnd(l.period)}. Ask an Admin.</span>
            ) : (
              <Button size="sm" variant={l.id === openId ? 'primary' : 'secondary'} onClick={() => open(l.id)}>
                Take register
              </Button>
            )}
          </div>
        ))}
      </div>

      {lesson && (
        <div className="border-t border-slate-200 pt-4 space-y-3">
          <p className="text-sm text-slate-600">
            Tick each pupil who is in the room. Anyone left unticked is recorded absent.
          </p>
          {pupils.length === 0 && <p className="text-sm text-slate-600">This class has no active pupils yet.</p>}
          <div className="divide-y divide-slate-100">
            {pupils.map((s) => (
              <div key={s.id} className="py-2 flex items-center justify-between gap-3">
                <label className="flex items-center gap-3 min-w-0 min-h-[44px] flex-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={present.includes(s.id)}
                    onChange={(e) => mark(s.id, 'present', e.target.checked)}
                    className="w-6 h-6 shrink-0 accent-[#15803D] cursor-pointer"
                  />
                  <span className="font-mono text-[13px] text-[#132A4A] shrink-0">{s.admissionNumber}</span>
                  <span className="text-[15px] font-medium text-[#0C1C33] truncate">{s.name}</span>
                </label>
                <label className="flex items-center gap-2 text-[13px] text-slate-600 min-h-[44px] cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={late.includes(s.id)}
                    onChange={(e) => mark(s.id, 'late', e.target.checked)}
                    className="w-5 h-5 accent-[#B45309] cursor-pointer"
                  />
                  Late
                </label>
              </div>
            ))}
          </div>
          <label className="block">
            <span className="text-[13px] font-medium text-slate-700">Note for the class teacher (optional)</span>
            <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] font-mono text-slate-600">
              Present {present.length} · Late {late.length} · Absent {pupils.length - present.length - late.length}
            </p>
            <Button onClick={() => void submit()} disabled={busy || pupils.length === 0}>{saved ? 'Save changes' : 'Submit register'}</Button>
          </div>
        </div>
      )}
    </div>
  );
};
