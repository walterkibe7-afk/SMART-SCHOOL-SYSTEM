// A whole exam at once: the grades sitting it and its papers by day and time.
import React, { useState } from 'react';
import { ExamKind, useSchool } from '../../data/schoolData';
import { Button, Field, Modal, inputClass } from '../../components/ui';

const GRADES = [1, 2, 3, 4, 5, 6];

export const TimetableForm: React.FC<{ subjects: string[] }> = ({ subjects }) => {
  const { today, addExamTimetable } = useSchool();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<ExamKind>('Exam');
  const [venue, setVenue] = useState('');
  const [grades, setGrades] = useState<number[]>(GRADES);
  const [papers, setPapers] = useState([{ date: today, time: '08:00', subject: '' }]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const change = (at: number, patch: Partial<(typeof papers)[number]>) => {
    setPapers(papers.map((p, i) => (i === at ? { ...p, ...patch } : p)));
    setError('');
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError('Name the exam.');
    if (grades.length === 0) return setError('Choose a grade.');
    if (papers.some((p) => !p.date || !p.time || !p.subject)) return setError('Give every paper a date, time and subject.');
    setBusy(true);
    const result = await addExamTimetable({ name, kind, venue, grades, papers });
    setBusy(false);
    if (!result.ok) return setError(result.error ?? '');
    setOpen(false);
    setName('');
    setPapers([{ date: today, time: '08:00', subject: '' }]);
  };

  return (
    <>
      <Button variant="primary" size="sm" onClick={() => setOpen(true)}>New exam timetable</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="New exam timetable">
        <form onSubmit={submit} className="space-y-4 text-left">
          <Field label="Name, such as End of Term 3">
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Type">
            <select value={kind} onChange={(e) => setKind(e.target.value as ExamKind)} className={inputClass}>
              <option value="Exam">Exam</option>
              <option value="CAT">CAT</option>
            </select>
          </Field>
          <Field label="Venue (optional)">
            <input value={venue} onChange={(e) => setVenue(e.target.value)} className={inputClass} />
          </Field>
          <fieldset>
            <legend className="text-[13px] font-medium text-slate-700 mb-1.5">Grades sitting it</legend>
            <div className="flex flex-wrap gap-4">
              {GRADES.map((g) => (
                <label key={g} className="flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    checked={grades.includes(g)}
                    onChange={(e) => setGrades(e.target.checked ? [...grades, g] : grades.filter((x) => x !== g))}
                  />
                  Grade {g}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-[13px] font-medium text-slate-700 mb-1.5">Papers</legend>
            {papers.map((p, i) => (
              <div key={i} className="grid grid-cols-2 gap-2 border border-slate-200 rounded-lg p-2">
                <input type="date" aria-label={`Date of paper ${i + 1}`} min={today} value={p.date} onChange={(e) => change(i, { date: e.target.value })} className={inputClass} />
                <input type="time" aria-label={`Time of paper ${i + 1}`} value={p.time} onChange={(e) => change(i, { time: e.target.value })} className={inputClass} />
                <select aria-label={`Subject of paper ${i + 1}`} value={p.subject} onChange={(e) => change(i, { subject: e.target.value })} className={inputClass}>
                  <option value="">Subject…</option>
                  {subjects.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <Button type="button" variant="ghost" size="sm" disabled={papers.length === 1} onClick={() => setPapers(papers.filter((_, x) => x !== i))}>
                  Remove
                </Button>
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm" onClick={() => setPapers([...papers, { ...papers[papers.length - 1], time: '10:30', subject: '' }])}>
              Add paper
            </Button>
          </fieldset>
          <p className="text-[13px] text-slate-600">
            Each class in the chosen grades gets the papers for the subjects it takes, with a free teacher as supervisor. You can change supervisors afterwards.
          </p>
          {error && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>Save timetable</Button>
          </div>
        </form>
      </Modal>
    </>
  );
};
