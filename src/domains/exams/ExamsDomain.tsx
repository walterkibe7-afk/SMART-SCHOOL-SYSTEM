import React, { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import {
  GradingSystem,
  formatDateDDMMYYYY,
  scoreTo844,
  scoreToCBC,
  scoreToCBCShort,
  useSchool,
} from '../../data/schoolData';
import {
  Button,
  PageHeader,
  SegmentedTabs,
  StatCard,
  StatusLabel,
} from '../../components/ui';
import { RecordForm, toOptions } from '../../components/ui/RecordForm';

type Tab = 'marks' | 'calendar' | 'report';

// Used until subject teachers are assigned on the Teachers screen
const SUBJECTS = ['Mathematics', 'English', 'Kiswahili', 'Science & Tech', 'Social Studies'];

export const ExamsDomain: React.FC = () => {
  const { state, role, activeTeacherId, canAccessClass, addRecord, updateExamMark } = useSchool();
  const [tab, setTab] = useState<Tab>('marks');
  const [system, setSystem] = useState<GradingSystem>('CBC');
  const [selectedSubject, setSelectedSubject] = useState('');
  const [selectedClass, setSelectedClass] = useState('');
  const [reportStudentId, setReportStudentId] = useState('');

  const classes = state.streams.filter((s) => canAccessClass(s.grade, s.stream));
  const classKeys = classes.map((c) => `${c.grade}-${c.stream}`);
  const classKey = classKeys.includes(selectedClass) ? selectedClass : classKeys[0] ?? '';
  const pupils = state.students.filter((s) => s.status === 'Active' && canAccessClass(s.grade, s.stream));

  // The subjects taught in the class, plus any that already have marks
  const taught = state.classSubjects.filter((x) => `${x.grade}-${x.stream}` === classKey);
  const inClass = new Set(pupils.filter((s) => `${s.grade}-${s.stream}` === classKey).map((s) => s.id));
  const leadsClass = classes.some((c) => `${c.grade}-${c.stream}` === classKey && c.classTeacherId === activeTeacherId);
  const names = [
    ...taught.map((x) => x.subject),
    ...(role !== 'Teacher' || leadsClass
      ? state.examMarks.filter((m) => inClass.has(m.studentId)).map((m) => m.subject)
      : []),
  ];
  const subjects = names.length > 0 || role === 'Teacher' ? [...new Set(names)] : SUBJECTS;
  const subject = subjects.includes(selectedSubject) ? selectedSubject : subjects[0] ?? '';
  const subjectTeacher = taught.find((x) => x.subject === subject);
  // A teacher enters marks only for what they teach; a class teacher can look at the rest
  const canEnter = role !== 'Teacher' || subjectTeacher?.teacherId === activeTeacherId;
  const allSubjects = [...new Set(state.classSubjects.map((x) => x.subject))].sort();

  // One row per pupil in the class, whether or not a mark has been entered yet
  const classMarks = pupils
    .filter((s) => `${s.grade}-${s.stream}` === classKey)
    .map((s) => ({
      id: s.id,
      studentId: s.id,
      admissionNumber: s.admissionNumber,
      studentName: s.name,
      subject,
      score: state.examMarks.find((m) => m.studentId === s.id && m.subject === subject)?.score ?? null,
    }));
  const missingCount = classMarks.filter((m) => m.score === null).length;

  const reportStudent = pupils.find((s) => s.id === reportStudentId) ?? pupils[0];
  const reportClass = state.streams.find((s) => s.grade === reportStudent?.grade && s.stream === reportStudent?.stream);
  const reportMarks = useMemo(
    () => state.examMarks.filter((m) => m.studentId === reportStudent?.id),
    [state.examMarks, reportStudent?.id],
  );
  const validScores = reportMarks.filter((m) => m.score !== null).map((m) => m.score as number);
  const reportAvg = validScores.length > 0 ? Math.round(validScores.reduce((a, b) => a + b, 0) / validScores.length) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Exams"
        subtitle="Assessment calendar, marks entry, CBC / 8-4-4 switch, and report card preview"
        domain="exams"
        action={
          <>
          {role !== 'Teacher' && (
            <RecordForm
              button="Schedule exam"
              title="Schedule exam"
              fields={[
                { name: 'name', label: 'Exam name' },
                { name: 'subject', label: 'Subject', type: 'select', options: toOptions(allSubjects.length > 0 ? allSubjects : SUBJECTS) },
                { name: 'grade', label: 'Grade', type: 'select', options: toOptions([1, 2, 3, 4, 5, 6]) },
                { name: 'date', label: 'Date', type: 'date' },
                { name: 'time', label: 'Time', type: 'time' },
                { name: 'venue', label: 'Venue', optional: true },
              ]}
              onSave={(v) =>
                addRecord('examEvents', {
                  name: v.name, subject: v.subject, grade: Number(v.grade) as 1, date: v.date,
                  time: v.time, venue: v.venue, status: 'Scheduled',
                }, 'Exams', v.name)
              }
            />
          )}
          <div className="inline-flex items-center p-1 bg-slate-200/80 rounded-lg">
            {(['CBC', '844'] as GradingSystem[]).map((sys) => (
              <button
                key={sys}
                type="button"
                onClick={() => setSystem(sys)}
                className={`px-3 py-1.5 min-h-[36px] text-[13px] font-semibold rounded-md cursor-pointer ${
                  system === sys ? 'bg-white text-[#0C1C33] shadow-xs' : 'text-slate-600'
                }`}
              >
                {sys === 'CBC' ? 'CBC Levels' : '8-4-4 (A–E)'}
              </button>
            ))}
          </div>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Scheduled exams" value={String(state.examEvents.length)} />
        <StatCard label="Missing marks" value={String(missingCount)} severity={missingCount > 0 ? 'amber' : 'green'} />
        <StatCard label="Active scale" value={system === 'CBC' ? 'CBC' : '8-4-4'} sublabel={system === 'CBC' ? 'EE / ME / AE / BE' : 'Grades A to E'} />
      </div>

      <SegmentedTabs
        tabs={[
          { id: 'marks', label: 'Marks Entry', count: missingCount },
          { id: 'calendar', label: 'Calendar', count: state.examEvents.length },
          { id: 'report', label: 'Report Card Preview' },
        ]}
        active={tab}
        onChange={(id) => setTab(id as Tab)}
      />

      {tab === 'marks' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <select
              value={classKey}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="min-h-[44px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-medium sm:w-48"
            >
              {classes.map((c) => (
                <option key={c.id} value={`${c.grade}-${c.stream}`}>Grade {c.grade} {c.stream}</option>
              ))}
            </select>
            <select
              aria-label="Subject"
              value={subject}
              onChange={(e) => setSelectedSubject(e.target.value)}
              className="min-h-[44px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-medium sm:w-52"
            >
              {subjects.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          {subjectTeacher && (
            <p className="text-[13px] text-slate-600">
              Subject teacher: {subjectTeacher.teacherName}
              {!canEnter && '. Only they can enter these marks.'}
            </p>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
                    <th className="py-3 px-4 whitespace-nowrap">Admission No.</th>
                    <th className="py-3 px-4 whitespace-nowrap">Student</th>
                    <th className="py-3 px-4 whitespace-nowrap">Score (0–100)</th>
                    <th className="py-3 px-4 whitespace-nowrap">
                      {system === 'CBC' ? 'CBC Performance Level' : '8-4-4 Grade'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[13px]">
                  {classMarks.map((mk) => {
                    const sev =
                      mk.score === null
                        ? 'red'
                        : mk.score >= 65
                          ? 'green'
                          : mk.score >= 50
                            ? 'amber'
                            : 'red';
                    return (
                      <tr key={mk.id}>
                        <td className="py-3 px-4 font-mono tabular-nums text-[#132A4A] whitespace-nowrap">{mk.admissionNumber}</td>
                        <td className="py-3 px-4 font-medium text-[#0C1C33] whitespace-nowrap">{mk.studentName}</td>
                        <td className="py-2.5 px-4">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            disabled={!canEnter}
                            value={mk.score ?? ''}
                            placeholder="Missing"
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw === '') updateExamMark(mk.studentId, mk.subject, null);
                              else {
                                const n = Math.max(0, Math.min(100, Number(raw)));
                                updateExamMark(mk.studentId, mk.subject, n);
                              }
                            }}
                            className={`w-24 min-h-[40px] px-3 border rounded-lg font-mono tabular-nums text-sm ${
                              mk.score === null ? 'border-[#FECACA] bg-[#FEF2F2]' : 'border-slate-300 bg-white'
                            }`}
                          />
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <StatusLabel severity={sev}>
                            {system === 'CBC' ? scoreToCBC(mk.score) : scoreTo844(mk.score)}
                          </StatusLabel>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'calendar' && (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {state.examEvents.map((ev) => (
            <div key={ev.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-[#0C1C33]">{ev.subject} · Grade {ev.grade}</p>
                <p className="text-[13px] font-mono tabular-nums text-slate-600 mt-0.5">
                  {formatDateDDMMYYYY(ev.date)} · {ev.time} · {ev.venue}
                </p>
              </div>
              <StatusLabel severity={ev.status === 'Completed' ? 'green' : ev.status === 'Marks Missing' ? 'amber' : 'green'}>
                {ev.status}
              </StatusLabel>
            </div>
          ))}
        </div>
      )}

      {tab === 'report' && !reportStudent && (
        <p className="text-sm text-slate-600">No students yet.</p>
      )}

      {tab === 'report' && reportStudent && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <select
              value={reportStudent.id}
              onChange={(e) => setReportStudentId(e.target.value)}
              className="min-h-[44px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-medium sm:w-72"
            >
              {pupils.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.admissionNumber} — {s.name} (G{s.grade} {s.stream})
                  </option>
                ))}
            </select>
            <Button variant="secondary" size="sm" onClick={() => window.print()}>
              <Printer className="w-4 h-4" />
              Print preview
            </Button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 max-w-3xl space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-slate-200">
              <div>
                <h2 className="text-xl font-semibold text-[#0C1C33]">Mlimani Ridge School</h2>
                <p className="text-[13px] text-slate-600">
                  Learner Progress Report · Term 3 · 2026 ({system === 'CBC' ? 'CBC Competency Scale' : '8-4-4 Grading'})
                </p>
              </div>
              <p className="font-mono text-sm font-semibold text-[#132A4A]">{reportStudent.admissionNumber}</p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
              <div><p className="text-[12px] text-slate-500">Learner</p><p className="font-semibold text-[#0C1C33]">{reportStudent.name}</p></div>
              <div><p className="text-[12px] text-slate-500">Class</p><p className="font-medium">Grade {reportStudent.grade} {reportStudent.stream}</p></div>
              <div><p className="text-[12px] text-slate-500">Average</p><p className="font-mono font-semibold text-[#132A4A]">{reportAvg !== null ? `${reportAvg}%` : 'Pending'}</p></div>
            </div>

            <table className="w-full text-left border-collapse border-t border-slate-200">
              <thead>
                <tr className="border-b border-slate-200 text-[12px] font-semibold text-slate-600">
                  <th className="py-2.5 pr-4">Learning Area</th>
                  <th className="py-2.5 px-4 text-right">Score</th>
                  <th className="py-2.5 pl-4">{system === 'CBC' ? 'CBC Level' : 'Grade'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {reportMarks.map((mk) => (
                  <tr key={mk.id}>
                    <td className="py-3 pr-4 font-medium text-[#0C1C33]">{mk.subject}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{mk.score ?? '—'}</td>
                    <td className="py-3 pl-4 font-medium text-slate-700">
                      {system === 'CBC' ? `${scoreToCBC(mk.score)} (${scoreToCBCShort(mk.score)})` : scoreTo844(mk.score)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <p className="text-[13px] text-slate-600 pt-3 border-t border-slate-200">
              Class teacher{reportClass?.classTeacherName ? ` (${reportClass.classTeacherName})` : ''} remark: Consistent effort throughout Term 3. Encourage daily reading in English and Kiswahili during the December holiday.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
