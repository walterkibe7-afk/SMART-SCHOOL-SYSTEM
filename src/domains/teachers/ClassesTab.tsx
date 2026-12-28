// Each class with the teacher in charge of it and the teacher of each subject.
import React, { useState } from 'react';
import { Outcome, StreamConfig, useSchool } from '../../data/schoolData';
import { Button, StatusLabel, inputClass } from '../../components/ui';

export const ClassesTab: React.FC = () => {
  const { state, role, activeTeacherId, canAccessClass, setClassTeacher, setSubjectTeacher } = useSchool();
  const canAssign = role === 'Admin';
  const [openId, setOpenId] = useState('');
  const [error, setError] = useState<{ id: string; text: string } | null>(null);
  const classes = state.streams.filter((s) => canAccessClass(s.grade, s.stream));

  const run = async (id: string, change: Promise<Outcome>) => {
    setError(null);
    const res = await change;
    if (!res.ok) setError({ id, text: res.error ?? 'Could not save.' });
  };
  const leads = (teacherId: string, except: StreamConfig) =>
    state.streams.find((s) => s.classTeacherId === teacherId && s.id !== except.id);

  if (classes.length === 0) {
    return <p className="text-sm text-slate-600">You have no classes yet. An Admin assigns them on this screen.</p>;
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
      {classes.map((c) => {
        const name = `Grade ${c.grade} ${c.stream}`;
        const subjects = state.classSubjects.filter((x) => x.grade === c.grade && x.stream === c.stream);
        const open = openId === c.id;
        return (
          <section key={c.id} aria-label={name} className="p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="sm:w-40 shrink-0">
                <p className="text-sm font-semibold text-[#0C1C33]">{name}</p>
                <p className="text-[12px] text-slate-500">{c.room}</p>
              </div>
              <div className="flex-1 min-w-0">
                {canAssign ? (
                  <label className="block">
                    <span className="text-[12px] text-slate-500">Class teacher</span>
                    <select
                      aria-label={`Class teacher of ${name}`}
                      className={`${inputClass} ${c.classTeacherId ? '' : 'border-[#B45309]'}`}
                      value={c.classTeacherId}
                      onChange={(e) => void run(c.id, setClassTeacher(c.id, e.target.value))}
                    >
                      <option value="">Not assigned</option>
                      {state.teachers.map((t) => {
                        const other = leads(t.id, c);
                        return (
                          <option key={t.id} value={t.id} disabled={Boolean(other)}>
                            {t.name}{other ? ` (Grade ${other.grade} ${other.stream})` : ''}
                          </option>
                        );
                      })}
                    </select>
                  </label>
                ) : (
                  <>
                    <p className="text-[12px] text-slate-500">Class teacher</p>
                    <p className="text-sm font-medium text-[#0C1C33]">{c.classTeacherName || 'Not assigned'}</p>
                  </>
                )}
              </div>
              {c.classTeacherId !== '' && c.classTeacherId === activeTeacherId && (
                <StatusLabel severity="green">Your class</StatusLabel>
              )}
              <Button size="sm" variant="secondary" aria-expanded={open} onClick={() => setOpenId(open ? '' : c.id)}>
                {open ? 'Hide' : 'Show'} subjects ({subjects.length})
              </Button>
            </div>

            {error?.id === c.id && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{error.text}</p>}

            {open && (
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                {subjects.length === 0 && (
                  <p className="p-3 text-sm text-slate-600">No subject teachers yet. Use “Assign subject” above.</p>
                )}
                {subjects.map((x) => {
                  const inThis = (l: (typeof state.timetable)[number]) =>
                    l.grade === c.grade && l.stream === c.stream && l.subject.toLowerCase() === x.subject.toLowerCase();
                  const lessons = state.timetable.filter(inThis);
                  // Someone already teaching at one of these times cannot take the subject over.
                  const busy = new Set(
                    state.timetable
                      .filter((l) => !inThis(l) && lessons.some((own) => own.day === l.day && own.period === l.period))
                      .map((l) => l.teacherId),
                  );
                  const free = state.teachers.filter((t) => t.id !== x.teacherId && !busy.has(t.id)).length;
                  return (
                    <div key={x.id} className="p-3 flex flex-col sm:flex-row sm:items-center gap-2 text-sm">
                      <p className="font-medium text-[#0C1C33] sm:w-56 shrink-0">{x.subject}</p>
                      {canAssign ? (
                        <>
                          <select
                            aria-label={`${x.subject} teacher for ${name}`}
                            className={inputClass}
                            value={x.teacherId}
                            onChange={(e) => void run(c.id, setSubjectTeacher(c.id, x.subject, e.target.value))}
                          >
                            {state.teachers.map((t) => {
                              const taken = t.id !== x.teacherId && busy.has(t.id);
                              return (
                                <option key={t.id} value={t.id} disabled={taken}>
                                  {t.name}{taken ? ' (busy at these times)' : ''}
                                </option>
                              );
                            })}
                          </select>
                          <span className="text-[12px] text-slate-500 sm:w-24 shrink-0">{free} free</span>
                          {lessons.length === 0 && (
                            <Button size="sm" variant="secondary" onClick={() => void run(c.id, setSubjectTeacher(c.id, x.subject, ''))}>
                              Remove
                            </Button>
                          )}
                        </>
                      ) : (
                        <p className="text-slate-700">{x.teacherName}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
};
