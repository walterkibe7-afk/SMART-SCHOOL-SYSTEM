// Take a register from the timetable: open today's lesson, tick who is in the room.
import React, { useState } from 'react';
import { formatDateDDMMYYYY, useSchool } from '../../data/schoolData';
import { Button, StatusLabel } from '../../components/ui';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const LessonRegister: React.FC = () => {
  const { state, role, today, activeTeacherId, submitClassRegister } = useSchool();
  const day = DAYS[new Date(`${today}T12:00:00Z`).getUTCDay()];
  const lessons = state.timetable.filter((l) => l.day === day);

  const [openId, setOpenId] = useState('');
  const [present, setPresent] = useState<string[]>([]);
  const [late, setLate] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const lesson = lessons.find((l) => l.id === openId);
  const taken = (l: (typeof lessons)[number]) =>
    state.registerSubmissions.some(
      (r) => r.date === today && r.period === l.period && r.grade === l.grade && r.stream === l.stream,
    );
  const pupils = lesson
    ? state.students
        .filter((s) => s.grade === lesson.grade && s.stream === lesson.stream && s.status === 'Active')
        .sort((a, b) => a.admissionNumber.localeCompare(b.admissionNumber))
    : [];

  const open = (id: string) => {
    setOpenId(id);
    setPresent([]);
    setLate([]);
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
    const res = await submitClassRegister(lesson.id, present, late);
    setBusy(false);
    if (res.ok) {
      setOpenId('');
      setMessage({ ok: true, text: `Register submitted: ${lesson.subject}, Grade ${lesson.grade} ${lesson.stream}.` });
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
              <StatusLabel severity="green">Register taken</StatusLabel>
            ) : (
              <Button size="sm" variant={l.id === openId ? 'primary' : 'secondary'} onClick={() => open(l.id)}>
                Take register
              </Button>
            )}
          </div>
        ))}
      </div>

      {lesson && !taken(lesson) && (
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
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] font-mono text-slate-600">
              Present {present.length} · Late {late.length} · Absent {pupils.length - present.length - late.length}
            </p>
            <Button onClick={() => void submit()} disabled={busy || pupils.length === 0}>Submit register</Button>
          </div>
        </div>
      )}
    </div>
  );
};
