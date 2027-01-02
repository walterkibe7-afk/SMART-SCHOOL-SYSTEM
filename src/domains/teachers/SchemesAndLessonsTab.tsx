import React, { useMemo, useState } from 'react';
import {
  GradeLevel,
  SchemeStatus,
  StreamName,
  formatDateDDMMYYYY,
  getTodayISO,
  useSchool,
} from '../../data/schoolData';
import {
  Button,
  Field,
  Modal,
  StatusLabel,
  inputClass,
} from '../../components/ui';

const KICD_SUBJECTS = [
  'English', 'Kiswahili', 'Kenya Sign Language', 'Mathematics', 'Religious Education',
  'Environmental Activities', 'Creative Activities', 'Science and Technology',
  'Agriculture', 'Social Studies', 'Creative Arts', 'Indigenous Language',
  'Arabic', 'French', 'German', 'Mandarin',
];

const STATUS_TONE: Record<SchemeStatus, 'amber' | 'green'> = {
  Planned: 'amber',
  'In Progress': 'amber',
  Completed: 'green',
};

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export const SchemesAndLessonsTab: React.FC = () => {
  const {
    state,
    term,
    year,
    addSchemeOfWork,
    importSchemesOfWork,
    updateSchemeStatus,
    deleteSchemeOfWork,
    addLessonPlan,
    deleteLessonPlan,
  } = useSchool();

  const [subView, setSubView] = useState<'schemes' | 'lessons'>('schemes');
  const [gradeFilter, setGradeFilter] = useState<'All' | GradeLevel>('All');
  const [areaFilter, setAreaFilter] = useState('All');

  // Add Scheme modal
  const [schemeModal, setSchemeModal] = useState(false);
  const [grade, setGrade] = useState<GradeLevel>(4);
  const [learningArea, setLearningArea] = useState('Mathematics');
  const [week, setWeek] = useState(1);
  const [strand, setStrand] = useState('');
  const [subStrand, setSubStrand] = useState('');
  const [lessonTopic, setLessonTopic] = useState('');
  const [learningOutcomes, setLearningOutcomes] = useState('');
  const [resources, setResources] = useState('');
  const [assessmentMethod, setAssessmentMethod] = useState('');

  // Import Scheme CSV modal
  const [importModal, setImportModal] = useState(false);
  const [csvText, setCsvText] = useState(
    'grade,learningArea,week,strand,subStrand,lessonTopic,learningOutcomes,resources,assessmentMethod\n4,Mathematics,1,Numbers,Whole Numbers,Place value up to 10000,Identify place value of digits,Place value chart,Oral & written quiz',
  );

  // Add Lesson Plan modal
  const [lessonModal, setLessonModal] = useState(false);
  const [lpSchemeId, setLpSchemeId] = useState('');
  const [lpGrade, setLpGrade] = useState<GradeLevel>(4);
  const [lpStream, setLpStream] = useState<StreamName>('Blue');
  const [lpArea, setLpArea] = useState('Mathematics');
  const [lpDate, setLpDate] = useState(getTodayISO());
  const [lpTime, setLpTime] = useState('08:00');
  const [lpObjectives, setLpObjectives] = useState('');
  const [lpActivities, setLpActivities] = useState('');
  const [lpReflection, setLpReflection] = useState('');

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const filteredSchemes = useMemo(
    () =>
      state.schemesOfWork.filter(
        (s) =>
          (gradeFilter === 'All' || s.grade === gradeFilter) &&
          (areaFilter === 'All' || s.learningArea === areaFilter),
      ),
    [state.schemesOfWork, gradeFilter, areaFilter],
  );

  const filteredLessons = useMemo(
    () =>
      state.lessonPlans.filter(
        (l) =>
          (gradeFilter === 'All' || l.grade === gradeFilter) &&
          (areaFilter === 'All' || l.learningArea === areaFilter),
      ),
    [state.lessonPlans, gradeFilter, areaFilter],
  );

  const handleAddScheme = async () => {
    if (!strand.trim() || !lessonTopic.trim()) return;
    setBusy(true);
    setMsg('');
    const res = await addSchemeOfWork({
      grade,
      learningArea,
      week,
      strand: strand.trim(),
      subStrand: subStrand.trim(),
      lessonTopic: lessonTopic.trim(),
      learningOutcomes: learningOutcomes.trim(),
      resources: resources.trim(),
      assessmentMethod: assessmentMethod.trim(),
    });
    setBusy(false);
    if (!res.ok) {
      setMsg(res.error ?? 'Could not add scheme.');
      return;
    }
    setStrand('');
    setSubStrand('');
    setLessonTopic('');
    setLearningOutcomes('');
    setResources('');
    setAssessmentMethod('');
    setSchemeModal(false);
  };

  const handleImportCsv = async () => {
    const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) {
      setMsg('Include a header row and at least one data row.');
      return;
    }
    const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
    const idx = (name: string) => headers.indexOf(name.toLowerCase());
    const rows = lines.slice(1).map((line) => {
      const cols = parseCsvLine(line);
      const get = (k: string) => {
        const i = idx(k);
        return i >= 0 ? cols[i] ?? '' : '';
      };
      return {
        grade: (Number(get('grade')) || 4) as GradeLevel,
        learningArea: get('learningArea') || 'Mathematics',
        week: Number(get('week')) || 1,
        strand: get('strand') || 'General',
        subStrand: get('subStrand'),
        lessonTopic: get('lessonTopic') || 'Topic',
        learningOutcomes: get('learningOutcomes'),
        resources: get('resources'),
        assessmentMethod: get('assessmentMethod'),
      };
    });
    setBusy(true);
    setMsg('');
    const res = await importSchemesOfWork(rows);
    setBusy(false);
    if (!res.ok) {
      setMsg(res.error ?? 'Import failed.');
      return;
    }
    setImportModal(false);
  };

  const handleAddLesson = async () => {
    if (!lpObjectives.trim()) return;
    setBusy(true);
    setMsg('');
    const res = await addLessonPlan({
      schemeId: lpSchemeId,
      grade: lpGrade,
      stream: lpStream,
      learningArea: lpArea,
      lessonDate: lpDate,
      lessonTime: lpTime,
      objectives: lpObjectives.trim(),
      activities: lpActivities.trim(),
      reflection: lpReflection.trim(),
    });
    setBusy(false);
    if (!res.ok) {
      setMsg(res.error ?? 'Could not save lesson plan.');
      return;
    }
    setLpObjectives('');
    setLpActivities('');
    setLpReflection('');
    setLessonModal(false);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubView('schemes')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
              subView === 'schemes' ? 'bg-[#132A4A] text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            Schemes of Work ({state.schemesOfWork.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView('lessons')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
              subView === 'lessons' ? 'bg-[#132A4A] text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            Lesson Planner ({state.lessonPlans.length})
          </button>

          <select
            className={`${inputClass} w-auto ml-2`}
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value === 'All' ? 'All' : (Number(e.target.value) as GradeLevel))}
          >
            <option value="All">All grades</option>
            {[1, 2, 3, 4, 5, 6].map((g) => (
              <option key={g} value={g}>Grade {g}</option>
            ))}
          </select>

          <select
            className={`${inputClass} w-auto`}
            value={areaFilter}
            onChange={(e) => setAreaFilter(e.target.value)}
          >
            <option value="All">All learning areas</option>
            {KICD_SUBJECTS.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => { setMsg(''); setImportModal(true); }}>
            Import Scheme CSV
          </Button>
          {subView === 'schemes' ? (
            <Button size="sm" onClick={() => { setMsg(''); setSchemeModal(true); }}>
              + Add Scheme Entry
            </Button>
          ) : (
            <Button size="sm" onClick={() => { setMsg(''); setLessonModal(true); }}>
              + New Lesson Plan
            </Button>
          )}
        </div>
      </div>

      {msg && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{msg}</div>}

      {subView === 'schemes' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Wk</th>
                <th className="text-left px-4 py-2.5 font-medium">Grade & Area</th>
                <th className="text-left px-4 py-2.5 font-medium">Strand / Topic</th>
                <th className="text-left px-4 py-2.5 font-medium">Learning Outcomes</th>
                <th className="text-left px-4 py-2.5 font-medium">Status</th>
                <th className="text-right px-4 py-2.5 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredSchemes.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-600">W{s.week}</td>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-slate-900">Grade {s.grade}</div>
                    <div className="text-xs text-slate-500">{s.learningArea}</div>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-slate-900">{s.lessonTopic}</div>
                    <div className="text-xs text-slate-500">{s.strand}{s.subStrand ? ` · ${s.subStrand}` : ''}</div>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-600 max-w-xs">{s.learningOutcomes || '—'}</td>
                  <td className="px-4 py-2.5">
                    <select
                      className="text-xs border border-slate-200 rounded-md px-2 py-1 bg-white"
                      value={s.status}
                      onChange={(e) => void updateSchemeStatus(s.id, e.target.value as SchemeStatus)}
                    >
                      <option value="Planned">Planned</option>
                      <option value="In Progress">In Progress</option>
                      <option value="Completed">Completed</option>
                    </select>
                    <div className="mt-1">
                      <StatusLabel severity={STATUS_TONE[s.status]}>{s.status}</StatusLabel>
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => {
                        setLpSchemeId(s.id);
                        setLpGrade(s.grade);
                        setLpArea(s.learningArea);
                        setLpObjectives(s.learningOutcomes || s.lessonTopic);
                        setLessonModal(true);
                      }}
                      className="text-xs text-[#132A4A] hover:underline font-medium"
                    >
                      Plan Lesson
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteSchemeOfWork(s.id)}
                      className="text-xs text-slate-400 hover:text-red-600"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
              {filteredSchemes.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400">
                    No schemes of work for {term} {year}. Add an entry or import from CSV.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredLessons.map((lp) => (
            <div key={lp.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
              <div className="flex items-start justify-between">
                <div>
                  <span className="text-xs font-semibold text-[#132A4A]">
                    Grade {lp.grade} {lp.stream} · {lp.learningArea}
                  </span>
                  <p className="text-xs text-slate-500">
                    {formatDateDDMMYYYY(lp.lessonDate)} {lp.lessonTime ? `at ${lp.lessonTime}` : ''}
                    {lp.teacherName ? ` · ${lp.teacherName}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void deleteLessonPlan(lp.id)}
                  className="text-xs text-slate-400 hover:text-red-600"
                >
                  Delete
                </button>
              </div>
              <div className="text-xs text-slate-800">
                <span className="font-semibold">Objectives:</span> {lp.objectives}
              </div>
              {lp.activities && (
                <div className="text-xs text-slate-600 bg-slate-50 rounded-lg p-2">
                  <span className="font-semibold">Activities:</span> {lp.activities}
                </div>
              )}
              {lp.reflection && (
                <div className="text-xs text-slate-500 italic">Reflection: {lp.reflection}</div>
              )}
            </div>
          ))}
          {filteredLessons.length === 0 && (
            <div className="col-span-full bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              No lesson plans yet. Create one directly or click "Plan Lesson" from a Scheme of Work row.
            </div>
          )}
        </div>
      )}

      {/* Add Scheme Modal */}
      <Modal
        open={schemeModal}
        onClose={() => setSchemeModal(false)}
        title={`Add Scheme of Work (${term} ${year})`}
      >
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <Field label="Grade">
              <select className={inputClass} value={grade} onChange={(e) => setGrade(Number(e.target.value) as GradeLevel)}>
                {[1, 2, 3, 4, 5, 6].map((g) => <option key={g} value={g}>Grade {g}</option>)}
              </select>
            </Field>
            <Field label="Learning Area">
              <select className={inputClass} value={learningArea} onChange={(e) => setLearningArea(e.target.value)}>
                {KICD_SUBJECTS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Field>
            <Field label="Week">
              <input type="number" min={1} max={20} className={inputClass} value={week} onChange={(e) => setWeek(Number(e.target.value) || 1)} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Strand">
              <input className={inputClass} value={strand} onChange={(e) => setStrand(e.target.value)} placeholder="e.g. Numbers" />
            </Field>
            <Field label="Sub-Strand">
              <input className={inputClass} value={subStrand} onChange={(e) => setSubStrand(e.target.value)} placeholder="e.g. Fractions" />
            </Field>
          </div>
          <Field label="Lesson Topic">
            <input className={inputClass} value={lessonTopic} onChange={(e) => setLessonTopic(e.target.value)} placeholder="e.g. Comparing unit fractions" />
          </Field>
          <Field label="Specific Learning Outcomes">
            <textarea className={inputClass} value={learningOutcomes} onChange={(e) => setLearningOutcomes(e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Resources">
              <input className={inputClass} value={resources} onChange={(e) => setResources(e.target.value)} />
            </Field>
            <Field label="Assessment Method">
              <input className={inputClass} value={assessmentMethod} onChange={(e) => setAssessmentMethod(e.target.value)} />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setSchemeModal(false)}>Cancel</Button>
            <Button disabled={busy} onClick={() => void handleAddScheme()}>
              {busy ? 'Saving…' : 'Save Scheme'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Import Scheme CSV Modal */}
      <Modal
        open={importModal}
        onClose={() => setImportModal(false)}
        title="Import Schemes of Work (CSV)"
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-600">
            Paste CSV rows or upload a `.csv` file with columns:
            <code className="block bg-slate-100 p-2 rounded mt-1 text-[11px]">
              grade,learningArea,week,strand,subStrand,lessonTopic,learningOutcomes,resources,assessmentMethod
            </code>
          </p>
          <input
            type="file"
            accept=".csv,text/csv"
            className="text-xs"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              void file.text().then(setCsvText);
            }}
          />
          <textarea
            className={`${inputClass} min-h-[160px] font-mono text-xs`}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setImportModal(false)}>Cancel</Button>
            <Button disabled={busy} onClick={() => void handleImportCsv()}>
              {busy ? 'Importing…' : 'Import Rows'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Add Lesson Plan Modal */}
      <Modal
        open={lessonModal}
        onClose={() => setLessonModal(false)}
        title="New Lesson Plan"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <Field label="Grade">
              <select className={inputClass} value={lpGrade} onChange={(e) => setLpGrade(Number(e.target.value) as GradeLevel)}>
                {[1, 2, 3, 4, 5, 6].map((g) => <option key={g} value={g}>Grade {g}</option>)}
              </select>
            </Field>
            <Field label="Stream">
              <select className={inputClass} value={lpStream} onChange={(e) => setLpStream(e.target.value as StreamName)}>
                <option value="Blue">Blue</option>
                <option value="Yellow">Yellow</option>
              </select>
            </Field>
            <Field label="Learning Area">
              <select className={inputClass} value={lpArea} onChange={(e) => setLpArea(e.target.value)}>
                {KICD_SUBJECTS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date">
              <input type="date" className={inputClass} value={lpDate} onChange={(e) => setLpDate(e.target.value)} />
            </Field>
            <Field label="Time">
              <input type="time" className={inputClass} value={lpTime} onChange={(e) => setLpTime(e.target.value)} />
            </Field>
          </div>
          <Field label="Lesson Objectives">
            <textarea className={inputClass} value={lpObjectives} onChange={(e) => setLpObjectives(e.target.value)} />
          </Field>
          <Field label="Learning Activities">
            <textarea className={inputClass} value={lpActivities} onChange={(e) => setLpActivities(e.target.value)} />
          </Field>
          <Field label="Teacher Reflection (optional)">
            <input className={inputClass} value={lpReflection} onChange={(e) => setLpReflection(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setLessonModal(false)}>Cancel</Button>
            <Button disabled={busy} onClick={() => void handleAddLesson()}>
              {busy ? 'Saving…' : 'Save Lesson Plan'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
