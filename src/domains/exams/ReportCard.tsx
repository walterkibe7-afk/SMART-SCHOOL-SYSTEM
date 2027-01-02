// One pupil's report card for one term: each subject in each CAT and exam, the averages,
// attendance and the class teacher's remark. Staff preview it and parents read it.
import React, { useState } from 'react';
import { Printer } from 'lucide-react';
import { GradingSystem, Student, scoreTo844, scoreToCBCShort, useSchool } from '../../data/schoolData';
import { Button, inputClass } from '../../components/ui';

/** `releasedOnly` keeps to published results, which is all a parent is ever sent. */
export const ReportCard: React.FC<{ student: Student; system?: GradingSystem; releasedOnly?: boolean; emptyText?: string }> = ({
  student, system = 'CBC', releasedOnly = false, emptyText = 'No exams this term.',
}) => {
  const { state, term, year } = useSchool();
  const [picked, setPicked] = useState('');

  const theirs = state.examEvents.filter(
    (e) => e.grade === student.grade && e.stream === student.stream && (!releasedOnly || (e.published && e.submittedAt)),
  );
  const current = `${year} ${term}`;
  // Newest first. Staff always get the current term, a parent only terms with something published.
  const terms = [...new Set([...(releasedOnly ? [] : [current]), ...theirs.map((e) => `${e.year} ${e.term}`)])].sort().reverse();
  const shown = terms.includes(picked) ? picked : terms[0];
  const exams = theirs.filter((e) => `${e.year} ${e.term}` === shown).sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  if (!shown || (releasedOnly && exams.length === 0)) return <p className="text-sm text-slate-600">{emptyText}</p>;

  const [shownYear, ...rest] = shown.split(' ');
  const shownTerm = rest.join(' ');
  const sittings = [...new Set(exams.map((e) => e.name))];
  const subjects = [...new Set(exams.map((e) => e.subject))].sort();
  const marks = new Map(state.examMarks.filter((m) => m.studentId === student.id).map((m) => [m.examId, m.score]));
  const cell = (subject: string, sitting: string) => {
    const paper = exams.find((e) => e.subject === subject && e.name === sitting);
    return { score: paper && marks.get(paper.id), absent: paper?.absentIds.includes(student.id) };
  };
  /** Absences and missing marks are left out, not counted as zero. */
  const average = (sitting: string) => {
    const scores = subjects.map((s) => cell(s, sitting).score).filter((s): s is number => s !== undefined);
    return scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
  };
  const level = (score: number) => (system === 'CBC' ? scoreToCBCShort(score) : scoreTo844(score));
  const remark = state.reportRemarks.find((r) => r.studentId === student.id && String(r.year) === shownYear && r.term === shownTerm);
  const lessons = state.termAttendance.find((a) => a.studentId === student.id && String(a.year) === shownYear && a.term === shownTerm);
  const classTeacher = state.streams.find((s) => s.grade === student.grade && s.stream === student.stream)?.classTeacherName;
  const leadership = state.leadershipRoles.filter((l) => l.studentId === student.id);
  const clubs = state.clubMemberships.filter((m) => m.studentId === student.id && !m.dateLeft);
  const awards = state.competitions.filter((c) => c.studentId === student.id);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {terms.length > 1 ? (
          <select aria-label="Term" value={shown} onChange={(e) => setPicked(e.target.value)} className={`${inputClass} sm:w-52`}>
            {terms.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        ) : <span />}
        <Button variant="secondary" size="sm" onClick={() => window.print()}>
          <Printer className="w-4 h-4" />
          Print
        </Button>
      </div>

      <div className="print-sheet bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="pb-3 border-b border-slate-200">
          <h3 className="text-lg font-semibold text-[#0C1C33]">Mlimani Ridge School</h3>
          <p className="text-[13px] text-slate-600">Progress report · {shownTerm} {shownYear}</p>
          <p className="mt-2 text-sm">
            <span className="font-semibold text-[#0C1C33]">{student.name}</span>
            <span className="text-slate-600"> · <span className="font-mono">{student.admissionNumber}</span> · Grade {student.grade} {student.stream}</span>
          </p>
        </div>

        {exams.length === 0 ? <p className="text-sm text-slate-600">{emptyText}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-[12px] font-semibold text-slate-600">
                  <th className="py-2 pr-3">Subject</th>
                  {sittings.map((s) => <th key={s} className="py-2 px-3 text-right">{s}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {subjects.map((subject) => (
                  <tr key={subject}>
                    <th scope="row" className="py-2 pr-3 font-medium text-[#0C1C33]">{subject}</th>
                    {sittings.map((s) => {
                      const { score, absent } = cell(subject, s);
                      return (
                        <td key={s} className="py-2 px-3 text-right whitespace-nowrap">
                          {score !== undefined ? <><span className="font-mono tabular-nums">{score}%</span> <span className="text-slate-500">{level(score)}</span></> : absent ? 'Absent' : '—'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr className="border-t border-slate-300 font-semibold">
                  <th scope="row" className="py-2 pr-3">Average</th>
                  {sittings.map((s) => {
                    const mean = average(s);
                    return <td key={s} className="py-2 px-3 text-right font-mono tabular-nums">{mean === null ? '—' : `${mean}% ${level(mean)}`}</td>;
                  })}
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {system === 'CBC' && <p className="text-[12px] text-slate-500">EE Exceeding · ME Meeting · AE Approaching · BE Below expectations</p>}
        {lessons && (
          <p className="text-[13px] text-slate-700">
            Lessons this term: present {lessons.present}, late {lessons.late}, absent {lessons.absent}.
          </p>
        )}
        {(leadership.length > 0 || clubs.length > 0 || awards.length > 0) && (
          <div className="pt-3 border-t border-slate-200 space-y-1.5 text-[13px] text-slate-700">
            <p className="font-semibold text-[#0C1C33]">Co-curricular &amp; Leadership (CBC)</p>
            {leadership.length > 0 && (
              <p>
                <span className="font-medium">Leadership:</span>{' '}
                {leadership.map((l) => `${l.roleTitle} (${l.scope})`).join(', ')}
              </p>
            )}
            {clubs.length > 0 && (
              <p>
                <span className="font-medium">Clubs &amp; Societies:</span>{' '}
                {clubs.map((c) => `${c.clubName} (${c.role})`).join(', ')}
              </p>
            )}
            {awards.length > 0 && (
              <p>
                <span className="font-medium">Competitions &amp; Awards:</span>{' '}
                {awards.map((a) => `${a.eventName} · ${a.level} (${a.award})`).join(', ')}
              </p>
            )}
          </div>
        )}
        <p className="text-[13px] text-slate-700 pt-3 border-t border-slate-200">
          <span className="font-semibold">Class teacher{classTeacher ? ` (${classTeacher})` : ''}: </span>
          {remark?.body ?? 'No remark yet.'}
        </p>
      </div>
    </div>
  );
};
