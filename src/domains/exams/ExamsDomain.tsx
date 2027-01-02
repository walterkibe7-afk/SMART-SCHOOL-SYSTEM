import React, { useState } from 'react';
import {
  ExamKind,
  GradingSystem,
  formatDateDDMMYYYY,
  useSchool,
} from '../../data/schoolData';
import { ExamDay } from './ExamDay';
import { PaperSheet } from './PaperSheet';
import { TimetableForm } from './TimetableForm';
import { ClassResults } from './ClassResults';
import { ReportCard } from './ReportCard';
import { CbcCompetencyTab } from './CbcCompetencyTab';
import { PortfolioTab } from './PortfolioTab';
import { ExamSeatingTab } from './ExamSeatingTab';
import {
  PageHeader,
  SegmentedTabs,
  StatCard,
  StatusLabel,
} from '../../components/ui';
import { RecordForm, toOptions } from '../../components/ui/RecordForm';

// A programme, not a learning area: it has lessons but no papers.
const examined = (subject: string) => subject !== 'Pastoral Programme';

type Tab = 'day' | 'marks' | 'cbc' | 'portfolio' | 'seating' | 'calendar' | 'results' | 'report';


export const ExamsDomain: React.FC = () => {
  const { state, role, today, activeTeacherId, canAccessClass, addRecord } = useSchool();
  const [tab, setTab] = useState<Tab>('day');
  const [system, setSystem] = useState<GradingSystem>('CBC');
  const [selectedSubject, setSelectedSubject] = useState('');
  const [selectedExam, setSelectedExam] = useState('');
  const [selectedClass, setSelectedClass] = useState('');
  const [reportStudentId, setReportStudentId] = useState('');

  const classes = state.streams.filter((s) => canAccessClass(s.grade, s.stream));
  const classKeys = classes.map((c) => `${c.grade}-${c.stream}`);
  const classKey = classKeys.includes(selectedClass) ? selectedClass : classKeys[0] ?? '';
  const pupils = state.students.filter((s) => s.status === 'Active' && canAccessClass(s.grade, s.stream));

  // The subjects taught in the class, plus any that already have an exam
  const examsHere = state.examEvents.filter((e) => String(e.grade) === classKey.split('-')[0] && (!e.stream || `${e.grade}-${e.stream}` === classKey));
  const taught = state.classSubjects.filter((x) => `${x.grade}-${x.stream}` === classKey);
  const leadsClass = classes.some((c) => `${c.grade}-${c.stream}` === classKey && c.classTeacherId === activeTeacherId);
  const names = [
    ...taught.map((x) => x.subject),
    ...(role !== 'Teacher' || leadsClass ? examsHere.map((e) => e.subject) : []),
  ];
  const subjects = [...new Set(names)].filter(examined);
  const subject = subjects.includes(selectedSubject) ? selectedSubject : subjects[0] ?? '';
  const subjectTeacher = taught.find((x) => x.subject === subject);
  const allSubjects = [...new Set(state.classSubjects.map((x) => x.subject))].filter(examined).sort();
  const mine = state.classSubjects.filter((x) => x.teacherId === activeTeacherId && examined(x.subject));

  // Marks belong to one CAT or exam, and can be entered from its day on
  const sittings = examsHere.filter((e) => e.subject.toLowerCase() === subject.toLowerCase() && e.date <= today);
  const exam = sittings.find((e) => e.id === selectedExam) ?? sittings[0];

  const missingCount = state.examEvents
    .filter((e) => role !== 'Teacher' || mine.some((x) => x.grade === e.grade && x.stream === e.stream && x.subject.toLowerCase() === e.subject.toLowerCase()))
    .reduce((sum, e) => sum + e.missing, 0);

  // Results and report cards belong to the exams office, and to each class teacher for their own class.
  const resultClasses = classes
    .filter((c) => role !== 'Teacher' || c.classTeacherId === activeTeacherId)
    .map((c) => `${c.grade}-${c.stream}`);
  const reportPupils = pupils.filter((s) => resultClasses.includes(`${s.grade}-${s.stream}`));
  const reportStudent = reportPupils.find((s) => s.id === reportStudentId) ?? reportPupils[0];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Exams"
        subtitle="CATs and exams, marks entry, CBC / 8-4-4 switch, and report card preview"
        domain="exams"
        action={
          <>
          {(role === 'Admin' || role === 'Exams officer') && <TimetableForm subjects={allSubjects} />}
          <RecordForm
            button="Add CAT or exam"
            title="Add a CAT or exam"
            fields={[
              { name: 'kind', label: 'Type', type: 'select', options: toOptions(['CAT', 'Exam']) },
              { name: 'name', label: 'Name, such as CAT 1 or End of term' },
              ...(role === 'Teacher'
                ? [{ name: 'taught', label: 'Class and subject', type: 'select' as const, options: mine.map((x) => ({ value: `${x.grade}|${x.stream}|${x.subject}`, label: `Grade ${x.grade} ${x.stream}, ${x.subject}` })) }]
                : [
                    { name: 'subject', label: 'Subject', type: 'select' as const, options: toOptions(allSubjects) },
                    { name: 'grade', label: 'Grade', type: 'select' as const, options: toOptions([1, 2, 3, 4, 5, 6]) },
                    { name: 'stream', label: 'Stream (both if left empty)', type: 'select' as const, optional: true, options: toOptions(['Blue', 'Yellow']) },
                  ]),
              { name: 'date', label: 'Date', type: 'date' },
              { name: 'time', label: 'Time', type: 'time' },
              { name: 'venue', label: 'Venue', optional: true },
            ]}
            onSave={(v) => {
              const [grade, stream, name] = v.taught ? v.taught.split('|') : [v.grade, v.stream, v.subject];
              return addRecord('examEvents', {
                name: v.name, kind: v.kind as ExamKind, subject: name, grade: Number(grade) as 1, stream: stream as 'Blue',
                date: v.date, time: v.time, venue: v.venue,
              });
            }}
          />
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
        <StatCard label="CATs and exams" value={String(state.examEvents.length)} />
        <StatCard label="Missing marks" value={String(missingCount)} severity={missingCount > 0 ? 'amber' : 'green'} />
        <StatCard label="Active scale" value={system === 'CBC' ? 'CBC' : '8-4-4'} sublabel={system === 'CBC' ? 'EE / ME / AE / BE' : 'Grades A to E'} />
      </div>

      <SegmentedTabs
        tabs={[
          { id: 'day', label: 'Exam day' },
          { id: 'marks', label: 'Marks Entry', count: missingCount },
          { id: 'cbc', label: 'CBC Competencies' },
          { id: 'portfolio', label: 'Portfolios', count: state.learnerPortfolios.length },
          { id: 'seating', label: 'Exam Seating' },
          { id: 'calendar', label: 'Calendar', count: state.examEvents.length },
          ...(resultClasses.length > 0 ? [{ id: 'results', label: 'Results' }, { id: 'report', label: 'Report Card Preview' }] : []),
        ]}
        active={tab}
        onChange={(id) => setTab(id as Tab)}
      />

      {tab === 'day' && <ExamDay emptyText="No papers today, and no marks waiting." />}

      {tab === 'cbc' && <CbcCompetencyTab />}

      {tab === 'portfolio' && <PortfolioTab />}

      {tab === 'seating' && <ExamSeatingTab />}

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
            {exam && (
              <select
                aria-label="CAT or exam"
                value={exam.id}
                onChange={(e) => setSelectedExam(e.target.value)}
                className="min-h-[44px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-medium sm:w-64"
              >
                {sittings.map((e) => <option key={e.id} value={e.id}>{e.kind}: {e.name} ({formatDateDDMMYYYY(e.date)})</option>)}
              </select>
            )}
          </div>
          {subjectTeacher && (
            <p className="text-[13px] text-slate-600">
              Subject teacher: {subjectTeacher.teacherName}
              {role === 'Teacher' && subjectTeacher.teacherId !== activeTeacherId && '. Only they can enter these marks.'}
            </p>
          )}

          {!exam && <p className="text-sm text-slate-600">No CAT or exam has been held in this subject yet. Add one first; marks open on its day.</p>}
          {exam && <PaperSheet key={exam.id} exam={exam} system={system} />}
        </div>
      )}

      {tab === 'calendar' && (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {state.examEvents.map((ev) => (
            <div key={ev.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-[#0C1C33]">{ev.kind}: {ev.name} · {ev.subject} · Grade {ev.grade} {ev.stream}</p>
                <p className="text-[13px] font-mono tabular-nums text-slate-600 mt-0.5">
                  {formatDateDDMMYYYY(ev.date)} · {ev.time}{ev.venue && ` · ${ev.venue}`}
                </p>
              </div>
              <StatusLabel severity={ev.status === 'Marks Missing' || ev.status === 'Ready to submit' ? 'amber' : 'green'}>
                {ev.status}
              </StatusLabel>
            </div>
          ))}
        </div>
      )}

      {tab === 'results' && <ClassResults classKeys={resultClasses} />}

      {tab === 'report' && !reportStudent && (
        <p className="text-sm text-slate-600">No students yet.</p>
      )}

      {tab === 'report' && reportStudent && (
        <div className="space-y-4 max-w-3xl">
          <select
            aria-label="Pupil"
            value={reportStudent.id}
            onChange={(e) => setReportStudentId(e.target.value)}
            className="min-h-[44px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-medium sm:w-72"
          >
            {reportPupils.map((s) => (
              <option key={s.id} value={s.id}>{s.admissionNumber} — {s.name} (G{s.grade} {s.stream})</option>
            ))}
          </select>
          <ReportCard key={reportStudent.id} student={reportStudent} system={system} />
        </div>
      )}
    </div>
  );
};
