// One paper of one class: who was absent, each pupil's mark, and submitting them.
// The server enforces who may do which; the screen only hides what would be refused.
import React, { useState } from 'react';
import { ExamEvent, GradingSystem, scoreTo844, scoreToCBC, useSchool } from '../../data/schoolData';
import { Button, StatusLabel } from '../../components/ui';

/** Whether the signed-in teacher teaches this paper's subject to its class, and whether they supervise it. */
export function useMyPart(exam: ExamEvent) {
  const { state, role, activeTeacherId } = useSchool();
  const subjectTeacher = state.classSubjects.find(
    (x) => x.grade === exam.grade && x.stream === exam.stream && x.subject.toLowerCase() === exam.subject.toLowerCase(),
  );
  const teacher = role === 'Teacher';
  return {
    subjectTeacher,
    teaches: teacher && subjectTeacher?.teacherId === activeTeacherId,
    supervises: teacher && exam.supervisorId === activeTeacherId,
    office: role === 'Admin' || role === 'Exams officer',
  };
}

/** How far the paper has got. A pupil is done once they have a mark or are marked absent. */
export function useProgress(exam: ExamEvent) {
  const { state } = useSchool();
  const pupils = state.students
    .filter((s) => s.grade === exam.grade && s.stream === exam.stream && s.status === 'Active')
    .sort((a, b) => a.name.localeCompare(b.name));
  const scores = new Map(state.examMarks.filter((m) => m.examId === exam.id).map((m) => [m.studentId, m.score]));
  const absent = new Set(exam.absentIds);
  return { pupils, scores, absent, done: pupils.filter((p) => scores.has(p.id) || absent.has(p.id)).length };
}

/** Saves when the person leaves the box or presses Enter, not at every key. */
const ScoreInput: React.FC<{ score: number | null; absent: boolean; disabled: boolean; label: string; onSave: (score: number | null) => void }> = ({ score, absent, disabled, label, onSave }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const save = () => {
    if (draft === null) return;
    const next = draft === '' ? null : Math.max(0, Math.min(100, Number(draft)));
    if (next !== score) onSave(next);
    setDraft(null);
  };
  return (
    <input
      type="number"
      min={0}
      max={100}
      step="0.5"
      aria-label={label}
      disabled={disabled || absent}
      value={draft ?? score ?? ''}
      placeholder={absent ? 'Absent' : 'Missing'}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === 'Enter' && save()}
      className={`w-28 min-h-[40px] px-3 border rounded-lg font-mono tabular-nums text-sm ${
        score === null && !absent ? 'border-[#FECACA] bg-[#FEF2F2]' : 'border-slate-300 bg-white'
      }`}
    />
  );
};

export const PaperSheet: React.FC<{ exam: ExamEvent; system?: GradingSystem }> = ({ exam, system = 'CBC' }) => {
  const { state, role, activeTeacherId, updateExamMark, setAbsent, submitMarks, reopenMarks } = useSchool();
  const { teaches, supervises, office } = useMyPart(exam);
  const { pupils, scores, absent, done } = useProgress(exam);
  const [error, setError] = useState('');

  const open = exam.started && !exam.submittedAt;
  const canEnter = open && (office || teaches);
  const canAttend = open && (office || supervises);
  // A supervisor who neither teaches the subject nor leads the class is not sent its marks.
  const leads = state.streams.some((s) => s.grade === exam.grade && s.stream === exam.stream && s.classTeacherId === activeTeacherId);
  const showMarks = role !== 'Teacher' || teaches || leads;
  const run = async (action: Promise<{ ok: boolean; error?: string }>) => setError((await action).error ?? '');

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-slate-600">
        {!exam.started
          ? 'Opens when the paper starts.'
          : exam.submittedAt
            ? `Marks submitted by ${exam.submittedBy}. They are locked.`
            : showMarks
              ? `${done} of ${pupils.length} done (marked or absent).`
              : `${absent.size} of ${pupils.length} marked absent.`}
      </p>
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
              <th className="py-3 px-4">Pupil</th>
              <th className="py-3 px-4">Absent</th>
              {showMarks && <th className="py-3 px-4 whitespace-nowrap">Score (0–100)</th>}
              {showMarks && <th className="py-3 px-4">{system === 'CBC' ? 'CBC level' : 'Grade'}</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-[13px]">
            {pupils.map((p) => {
              const score = scores.get(p.id) ?? null;
              const away = absent.has(p.id);
              const sn = state.specialNeeds.find((x) => x.studentId === p.id && x.status === 'Active');
              return (
                <tr key={p.id}>
                  <td className="py-3 px-4">
                    <span className="block font-medium text-[#0C1C33]">{p.name}</span>
                    <span className="block font-mono text-[12px] text-slate-500">{p.admissionNumber}</span>
                    {sn && (
                      <span className="inline-block mt-1 px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[11px] font-medium">
                        IEP: {sn.category}
                        {sn.extraTimeMinutes > 0 ? ` · +${sn.extraTimeMinutes}m` : ''}
                        {sn.accommodations.length > 0 ? ` (${sn.accommodations.join(', ')})` : ''}
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-4">
                    <input
                      type="checkbox"
                      className="w-5 h-5"
                      aria-label={`${p.name} was absent`}
                      checked={away}
                      disabled={!canAttend || score !== null}
                      onChange={(e) => void run(setAbsent(exam.id, p.id, e.target.checked))}
                    />
                  </td>
                  {showMarks && (
                    <td className="py-2.5 px-4">
                      <ScoreInput
                        score={score}
                        absent={away}
                        disabled={!canEnter}
                        label={`Score of ${p.name}`}
                        onSave={(value) => updateExamMark(exam.id, p.id, value)}
                      />
                    </td>
                  )}
                  {showMarks && (
                    <td className="py-3 px-4 whitespace-nowrap">
                      {away ? (
                        'Absent'
                      ) : (
                        <StatusLabel severity={score === null ? 'red' : score >= 65 ? 'green' : score >= 50 ? 'amber' : 'red'}>
                          {system === 'CBC' ? scoreToCBC(score) : scoreTo844(score)}
                        </StatusLabel>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {error && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{error}</p>}
      {canEnter && (
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" disabled={done < pupils.length} onClick={() => void run(submitMarks(exam.id))}>Submit marks</Button>
          {done < pupils.length && <span className="text-[13px] text-slate-600">{pupils.length - done} without a mark or “Absent”.</span>}
        </div>
      )}
      {office && exam.submittedAt && (
        <Button size="sm" variant="secondary" onClick={() => void run(reopenMarks(exam.id))}>
          {exam.published ? 'Reopen marks (hides the results from parents)' : 'Reopen marks'}
        </Button>
      )}
    </div>
  );
};
