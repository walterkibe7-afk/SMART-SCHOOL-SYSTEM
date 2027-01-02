import React, { useMemo, useState } from 'react';
import {
  CbcPerformanceLevel,
  GradeLevel,
  Outcome,
  useSchool,
} from '../../data/schoolData';
import {
  Button,
  Field,
  Modal,
  StatusLabel,
  inputClass,
} from '../../components/ui';

const LEVELS: { code: CbcPerformanceLevel; label: string; tone: 'red' | 'amber' | 'green' | 'blue' }[] = [
  { code: 'BE', label: 'Below Expectations', tone: 'red' },
  { code: 'AE', label: 'Approaching Expectations', tone: 'amber' },
  { code: 'ME', label: 'Meeting Expectations', tone: 'green' },
  { code: 'EE', label: 'Exceeding Expectations', tone: 'blue' },
];

const KICD_AREAS: Record<number, string[]> = {
  1: ['English', 'Kiswahili', 'Kenya Sign Language', 'Mathematics', 'Religious Education', 'Environmental Activities', 'Indigenous Language', 'Creative Activities'],
  2: ['English', 'Kiswahili', 'Kenya Sign Language', 'Mathematics', 'Religious Education', 'Environmental Activities', 'Indigenous Language', 'Creative Activities'],
  3: ['English', 'Kiswahili', 'Kenya Sign Language', 'Mathematics', 'Religious Education', 'Environmental Activities', 'Indigenous Language', 'Creative Activities'],
  4: ['English', 'Kiswahili', 'Kenya Sign Language', 'Mathematics', 'Religious Education', 'Science and Technology', 'Agriculture', 'Social Studies', 'Creative Arts', 'Indigenous Language', 'Arabic', 'French', 'German', 'Mandarin'],
  5: ['English', 'Kiswahili', 'Kenya Sign Language', 'Mathematics', 'Religious Education', 'Science and Technology', 'Agriculture', 'Social Studies', 'Creative Arts', 'Indigenous Language', 'Arabic', 'French', 'German', 'Mandarin'],
  6: ['English', 'Kiswahili', 'Kenya Sign Language', 'Mathematics', 'Religious Education', 'Science and Technology', 'Agriculture', 'Social Studies', 'Creative Arts', 'Indigenous Language', 'Arabic', 'French', 'German', 'Mandarin'],
};

export const CbcCompetencyTab: React.FC = () => {
  const {
    state,
    term,
    year,
    canAccessClass,
    addCbcStrand,
    addCbcSubStrand,
    addCbcCompetency,
    upsertCbcAssessment,
  } = useSchool();

  const classes = useMemo(
    () => state.streams.filter((s) => canAccessClass(s.grade, s.stream)),
    [state.streams, canAccessClass],
  );
  const [selectedClass, setSelectedClass] = useState('');
  const activeClass = classes.find((c) => `${c.grade}-${c.stream}` === selectedClass) ?? classes[0];
  const grade = (activeClass?.grade ?? 4) as GradeLevel;

  const areas = KICD_AREAS[grade] ?? KICD_AREAS[4];
  const [selectedArea, setSelectedArea] = useState('');
  const learningArea = areas.includes(selectedArea) ? selectedArea : areas[0];

  const strands = useMemo(
    () => state.cbcStrands.filter((s) => s.grade === grade && s.learningArea === learningArea),
    [state.cbcStrands, grade, learningArea],
  );
  const [selectedStrandId, setSelectedStrandId] = useState('');
  const activeStrand = strands.find((s) => s.id === selectedStrandId) ?? strands[0];

  const subStrands = activeStrand?.subStrands ?? [];
  const [selectedSubStrandId, setSelectedSubStrandId] = useState('');
  const activeSubStrand = subStrands.find((ss) => ss.id === selectedSubStrandId) ?? subStrands[0];

  const competencies = activeSubStrand?.competencies ?? [];
  const [selectedCompId, setSelectedCompId] = useState('');
  const activeComp = competencies.find((c) => c.id === selectedCompId) ?? competencies[0];

  const pupils = useMemo(
    () =>
      activeClass
        ? state.students
            .filter((s) => s.status === 'Active' && s.grade === activeClass.grade && s.stream === activeClass.stream)
            .sort((a, b) => a.name.localeCompare(b.name))
        : [],
    [state.students, activeClass],
  );

  // Modals for extending the CBC tree
  const [modalMode, setModalMode] = useState<'strand' | 'subStrand' | 'competency' | null>(null);
  const [code, setCode] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const [notes, setNotes] = useState<Record<string, string>>({});

  const assessmentMap = useMemo(() => {
    const m = new Map<string, { level: CbcPerformanceLevel; evidenceNote: string }>();
    if (!activeComp) return m;
    for (const a of state.cbcAssessments) {
      if (a.competencyId === activeComp.id && a.term === term && a.year === year) {
        m.set(a.studentId, { level: a.level, evidenceNote: a.evidenceNote });
      }
    }
    return m;
  }, [state.cbcAssessments, activeComp, term, year]);

  const counts = useMemo(() => {
    const c = { BE: 0, AE: 0, ME: 0, EE: 0 };
    for (const p of pupils) {
      const a = assessmentMap.get(p.id);
      if (a) c[a.level] += 1;
    }
    return c;
  }, [pupils, assessmentMap]);

  const handleSaveTree = async () => {
    if (!nameInput.trim()) return;
    setBusy(true);
    setMsg('');
    let res: Outcome = { ok: false, error: 'Select parent item first' };
    if (modalMode === 'strand') {
      res = await addCbcStrand({ grade, learningArea, name: nameInput.trim(), code: code.trim() });
    } else if (modalMode === 'subStrand' && activeStrand) {
      res = await addCbcSubStrand({ strandId: activeStrand.id, name: nameInput.trim(), code: code.trim() });
    } else if (modalMode === 'competency' && activeSubStrand) {
      res = await addCbcCompetency({ subStrandId: activeSubStrand.id, description: nameInput.trim(), code: code.trim() });
    }
    setBusy(false);
    if (!res.ok) {
      setMsg(res.error ?? 'Could not save.');
      return;
    }
    setNameInput('');
    setCode('');
    setModalMode(null);
  };

  const ratePupil = async (studentId: string, level: CbcPerformanceLevel) => {
    if (!activeComp) return;
    const evidenceNote = notes[studentId] ?? assessmentMap.get(studentId)?.evidenceNote ?? '';
    const res = await upsertCbcAssessment({
      studentId,
      competencyId: activeComp.id,
      level,
      evidenceNote,
    });
    if (!res.ok) setMsg(res.error ?? 'Could not save rating.');
  };

  return (
    <div className="space-y-5">
      {/* Tree selectors */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              CBC Competency Hierarchy (Learning Area → Strand → Sub-Strand → Competency)
            </h3>
            <p className="text-xs text-slate-500">
              Assess learners using KICD performance levels: BE (Below), AE (Approaching), ME (Meeting), EE (Exceeding)
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => { setMsg(''); setModalMode('strand'); }}>
              + Strand
            </Button>
            <Button size="sm" variant="secondary" disabled={!activeStrand} onClick={() => { setMsg(''); setModalMode('subStrand'); }}>
              + Sub-Strand
            </Button>
            <Button size="sm" variant="secondary" disabled={!activeSubStrand} onClick={() => { setMsg(''); setModalMode('competency'); }}>
              + Competency
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Field label="Class">
            <select
              className={inputClass}
              value={activeClass ? `${activeClass.grade}-${activeClass.stream}` : ''}
              onChange={(e) => setSelectedClass(e.target.value)}
            >
              {classes.map((c) => (
                <option key={`${c.grade}-${c.stream}`} value={`${c.grade}-${c.stream}`}>
                  Grade {c.grade} {c.stream}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Learning Area">
            <select
              className={inputClass}
              value={learningArea}
              onChange={(e) => setSelectedArea(e.target.value)}
            >
              {areas.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </Field>

          <Field label="Strand">
            <select
              className={inputClass}
              value={activeStrand?.id ?? ''}
              onChange={(e) => setSelectedStrandId(e.target.value)}
            >
              {strands.length === 0 ? (
                <option value="">No strands yet — click + Strand</option>
              ) : (
                strands.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code ? `${s.code} · ` : ''}{s.name}
                  </option>
                ))
              )}
            </select>
          </Field>

          <Field label="Sub-Strand">
            <select
              className={inputClass}
              value={activeSubStrand?.id ?? ''}
              onChange={(e) => setSelectedSubStrandId(e.target.value)}
            >
              {subStrands.length === 0 ? (
                <option value="">No sub-strands yet</option>
              ) : (
                subStrands.map((ss) => (
                  <option key={ss.id} value={ss.id}>
                    {ss.code ? `${ss.code} · ` : ''}{ss.name}
                  </option>
                ))
              )}
            </select>
          </Field>
        </div>

        {competencies.length > 0 && (
          <div className="pt-2 border-t border-slate-100">
            <p className="text-xs font-medium text-slate-600 mb-2">Specific Competency</p>
            <div className="flex flex-wrap gap-2">
              {competencies.map((c) => {
                const selected = c.id === activeComp?.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCompId(c.id)}
                    className={`text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
                      selected
                        ? 'bg-[#132A4A] text-white border-[#132A4A]'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {c.code && <span className="font-mono font-semibold mr-1.5">{c.code}</span>}
                    {c.description}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {msg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{msg}</div>
      )}

      {/* Assessment table */}
      {activeComp ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
            <div className="text-xs text-slate-700">
              <span className="font-semibold text-slate-900">Assessing:</span> {activeComp.description}
            </div>
            <div className="flex items-center gap-2 text-xs">
              <StatusLabel severity="green">EE: {counts.EE}</StatusLabel>
              <StatusLabel severity="green">ME: {counts.ME}</StatusLabel>
              <StatusLabel severity="amber">AE: {counts.AE}</StatusLabel>
              <StatusLabel severity="red">BE: {counts.BE}</StatusLabel>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium">Adm No.</th>
                  <th className="text-left px-4 py-2.5 font-medium">Learner</th>
                  <th className="text-left px-4 py-2.5 font-medium">Performance Level</th>
                  <th className="text-left px-4 py-2.5 font-medium">Observation / Evidence Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pupils.map((p) => {
                  const existing = assessmentMap.get(p.id);
                  const noteVal = notes[p.id] ?? existing?.evidenceNote ?? '';
                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{p.admissionNumber}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{p.name}</td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-1.5">
                          {LEVELS.map((lvl) => {
                            const active = existing?.level === lvl.code;
                            return (
                              <button
                                key={lvl.code}
                                type="button"
                                title={lvl.label}
                                onClick={() => void ratePupil(p.id, lvl.code)}
                                className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors ${
                                  active
                                    ? lvl.code === 'EE'
                                      ? 'bg-blue-600 text-white border-blue-600'
                                      : lvl.code === 'ME'
                                      ? 'bg-emerald-600 text-white border-emerald-600'
                                      : lvl.code === 'AE'
                                      ? 'bg-amber-500 text-white border-amber-500'
                                      : 'bg-red-600 text-white border-red-600'
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {lvl.code}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          type="text"
                          className={`${inputClass} py-1 text-xs`}
                          placeholder="Evidence or observation note..."
                          value={noteVal}
                          onChange={(e) => setNotes((prev) => ({ ...prev, [p.id]: e.target.value }))}
                          onBlur={() => {
                            if (existing && noteVal !== existing.evidenceNote) {
                              void ratePupil(p.id, existing.level);
                            }
                          }}
                        />
                      </td>
                    </tr>
                  );
                })}
                {pupils.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-400">
                      No active learners in this class.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          Select or create a Strand, Sub-Strand, and Competency above to assess learners.
        </div>
      )}

      <Modal
        open={modalMode !== null}
        onClose={() => setModalMode(null)}
        title={
          modalMode === 'strand'
            ? `Add Strand — Grade ${grade} ${learningArea}`
            : modalMode === 'subStrand'
            ? `Add Sub-Strand — ${activeStrand?.name ?? ''}`
            : `Add Competency — ${activeSubStrand?.name ?? ''}`
        }
      >
        <div className="space-y-3">
          <Field label="Code (optional)">
            <input
              className={inputClass}
              placeholder="e.g. MAT.4.1"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </Field>
          <Field label={modalMode === 'competency' ? 'Competency Description' : 'Name'}>
            <input
              className={inputClass}
              placeholder={
                modalMode === 'competency'
                  ? 'e.g. Solve multi-step word problems involving whole numbers'
                  : 'e.g. Measurement'
              }
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalMode(null)}>Cancel</Button>
            <Button disabled={busy || !nameInput.trim()} onClick={() => void handleSaveTree()}>
              {busy ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
