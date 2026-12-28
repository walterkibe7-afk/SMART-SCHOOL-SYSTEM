// Getting one class's results to its parents: what is still missing, the class teacher's
// remarks, and publishing. The server refuses anything incomplete.
import React, { useState } from 'react';
import { ExamEvent, Outcome, Student, useSchool } from '../../data/schoolData';
import { Button, StatusLabel, inputClass } from '../../components/ui';

const Remark: React.FC<{ student: Student; locked: boolean }> = ({ student, locked }) => {
  const { state, term, year, saveRemark } = useSchool();
  const saved = state.reportRemarks.find((r) => r.studentId === student.id && r.year === year && r.term === term)?.body ?? '';
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  const save = async () => {
    if (draft === null || draft.trim() === saved) return setDraft(null);
    const result = await saveRemark(student.id, draft);
    setError(result.error ?? '');
    // What was typed stays if it could not be saved.
    if (result.ok) setDraft(null);
  };
  return (
    <li className="py-3">
      <label className="block">
        <span className="block text-sm font-medium text-[#0C1C33] mb-1">{student.name}</span>
        <textarea
          rows={2}
          maxLength={500}
          disabled={locked}
          value={draft ?? saved}
          placeholder="Remark for the report card"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => void save()}
          className={inputClass}
        />
      </label>
      {error && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{error}</p>}
    </li>
  );
};

/** `classKey` is like `5-Blue`. */
export const ClassResults: React.FC<{ classKeys: string[] }> = ({ classKeys }) => {
  const { state, role, term, year, publishResults, withdrawResults } = useSchool();
  const [pickedClass, setPickedClass] = useState('');
  const [pickedName, setPickedName] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const office = role === 'Admin' || role === 'Exams officer';

  const thisTerm = state.examEvents.filter((e) => e.year === year && e.term === term);
  const classKey = classKeys.includes(pickedClass) ? pickedClass : classKeys[0] ?? '';
  const inClass = (x: { grade: number; stream: string }) => `${x.grade}-${x.stream}` === classKey;
  // Latest first, so the exam being worked on is the one that opens.
  const names = [...new Set(thisTerm.filter((e) => inClass(e) && e.started).sort((a, b) => b.date.localeCompare(a.date)).map((e) => e.name))];
  const name = names.includes(pickedName) ? pickedName : names[0] ?? '';

  const pupilsOf = (key: string) =>
    state.students.filter((s) => `${s.grade}-${s.stream}` === key && s.status === 'Active').sort((a, b) => a.name.localeCompare(b.name));
  const remarked = new Set(state.reportRemarks.filter((r) => r.year === year && r.term === term).map((r) => r.studentId));

  /** Where one class stands with the chosen exam. */
  const standing = (key: string) => {
    const papers = thisTerm.filter((e) => `${e.grade}-${e.stream}` === key && e.name === name);
    const open = papers.filter((e) => !e.submittedAt);
    const isExam = papers.some((e) => e.kind === 'Exam');
    const silent = isExam ? pupilsOf(key).filter((p) => !remarked.has(p.id)).length : 0;
    const published = papers.length > 0 && papers.every((e) => e.published);
    return { papers, open, isExam, silent, published, ready: papers.length > 0 && !published && open.length === 0 && silent === 0 };
  };
  const here = standing(classKey);
  const pupils = pupilsOf(classKey);
  // A published end of term report card does not change under the parents reading it.
  const locked = thisTerm.some((e) => inClass(e) && e.kind === 'Exam' && e.published);
  const ready = office ? classKeys.filter((key) => standing(key).ready) : [];

  const sitting = (key: string) => {
    const [grade, stream] = key.split('-');
    return { name, year, term, grade: Number(grade), stream };
  };
  const run = async (actions: (() => Promise<Outcome>)[]) => {
    setBusy(true);
    let problem = '';
    for (const action of actions) problem = (await action()).error ?? problem;
    setMessage(problem);
    setBusy(false);
  };
  const teacherOf = (e: ExamEvent) =>
    state.classSubjects.find((x) => x.grade === e.grade && x.stream === e.stream && x.subject.toLowerCase() === e.subject.toLowerCase())?.teacherName;

  if (classKeys.length === 0) return <p className="text-sm text-slate-600">Only a class teacher or the exams office handles results.</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-3">
        {classKeys.length > 1 && (
          <select aria-label="Class" value={classKey} onChange={(e) => { setPickedClass(e.target.value); setMessage(''); }} className={`${inputClass} sm:w-48`}>
            {classKeys.map((key) => <option key={key} value={key}>Grade {key.replace('-', ' ')}</option>)}
          </select>
        )}
        {name && (
          <select aria-label="CAT or exam" value={name} onChange={(e) => { setPickedName(e.target.value); setMessage(''); }} className={`${inputClass} sm:w-64`}>
            {names.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        )}
      </div>

      {!name && <p className="text-sm text-slate-600">No exam has started for this class this term.</p>}
      {name && (
        <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-[#0C1C33]">{name} · Grade {classKey.replace('-', ' ')}</h2>
            <StatusLabel severity={here.published ? 'green' : 'amber'}>{here.published ? 'Published to parents' : 'Parents cannot see it yet'}</StatusLabel>
          </div>
          <p className="text-sm text-slate-700">
            {here.papers.length - here.open.length} of {here.papers.length} papers submitted.
            {here.isExam && ` ${pupils.length - here.silent} of ${pupils.length} remarks written.`}
          </p>
          {here.open.length > 0 && (
            <ul className="text-[13px] text-slate-600 list-disc pl-5">
              {here.open.map((e) => <li key={e.id}>{e.subject}: waiting for {teacherOf(e) ?? 'a subject teacher'}</li>)}
            </ul>
          )}
          {office && (
            <div className="flex flex-wrap gap-2">
              {here.published ? (
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run([() => withdrawResults(sitting(classKey))])}>Withdraw from parents</Button>
              ) : (
                <Button size="sm" disabled={busy || !here.ready} onClick={() => void run([() => publishResults(sitting(classKey))])}>Publish to parents</Button>
              )}
              {ready.length > 1 && (
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run(ready.map((key) => () => publishResults(sitting(key))))}>
                  Publish all {ready.length} ready classes
                </Button>
              )}
            </div>
          )}
          {message && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{message}</p>}
        </section>
      )}

      <section className="bg-white border border-slate-200 rounded-xl p-4">
        <h2 className="text-base font-semibold text-[#0C1C33]">Remarks for {term} {year}</h2>
        {locked && <p className="text-[13px] text-slate-600">Published, so locked. The exams office can withdraw the results to allow a change.</p>}
        <ul className="divide-y divide-slate-100">
          {pupils.map((p) => <Remark key={p.id} student={p} locked={locked} />)}
        </ul>
      </section>
    </div>
  );
};
