import React, { useMemo, useState } from 'react';
import {
  PortfolioEvidenceType,
  formatDateDDMMYYYY,
  useSchool,
} from '../../data/schoolData';
import {
  Button,
  Field,
  Modal,
  StatusLabel,
  inputClass,
} from '../../components/ui';

const EVIDENCE_TYPES: PortfolioEvidenceType[] = ['Observation', 'Photo', 'Document', 'Project', 'Audio'];

export const PortfolioTab: React.FC = () => {
  const { state, role, canAccessClass, addPortfolioEntry, deletePortfolioEntry } = useSchool();
  const canEdit = role === 'Admin' || role === 'Exams officer' || role === 'Teacher';

  const pupils = useMemo(
    () =>
      state.students
        .filter((s) => s.status === 'Active' && canAccessClass(s.grade, s.stream))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [state.students, canAccessClass],
  );

  const [filterStudentId, setFilterStudentId] = useState('all');
  const [filterArea, setFilterArea] = useState('all');
  const [open, setOpen] = useState(false);

  const [studentId, setStudentId] = useState('');
  const [learningArea, setLearningArea] = useState('Mathematics');
  const [strandId, setStrandId] = useState('');
  const [title, setTitle] = useState('');
  const [evidenceType, setEvidenceType] = useState<PortfolioEvidenceType>('Observation');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [observation, setObservation] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const studentMap = useMemo(() => new Map(state.students.map((s) => [s.id, s])), [state.students]);
  const strandMap = useMemo(() => new Map(state.cbcStrands.map((s) => [s.id, s])), [state.cbcStrands]);

  const areas = useMemo(() => {
    const set = new Set<string>(['Mathematics', 'English', 'Kiswahili', 'Science and Technology', 'Creative Arts', 'Social Studies', 'Agriculture']);
    state.learnerPortfolios.forEach((p) => set.add(p.learningArea));
    state.cbcStrands.forEach((s) => set.add(s.learningArea));
    return [...set].sort();
  }, [state.learnerPortfolios, state.cbcStrands]);

  const filtered = useMemo(() => {
    return state.learnerPortfolios.filter((p) => {
      if (filterStudentId !== 'all' && p.studentId !== filterStudentId) return false;
      if (filterArea !== 'all' && p.learningArea !== filterArea) return false;
      return true;
    });
  }, [state.learnerPortfolios, filterStudentId, filterArea]);

  const selectedStudent = pupils.find((p) => p.id === (studentId || pupils[0]?.id));
  const matchingStrands = useMemo(
    () =>
      state.cbcStrands.filter(
        (s) => s.learningArea === learningArea && (!selectedStudent || s.grade === selectedStudent.grade),
      ),
    [state.cbcStrands, learningArea, selectedStudent],
  );

  const handleSave = async () => {
    const sid = studentId || pupils[0]?.id;
    if (!sid || !title.trim()) {
      setErr('Select a learner and enter a title.');
      return;
    }
    setBusy(true);
    setErr('');
    const res = await addPortfolioEntry({
      studentId: sid,
      learningArea,
      strandId: strandId || undefined,
      title: title.trim(),
      observation: observation.trim(),
      evidenceType,
      evidenceUrl: evidenceUrl.trim(),
    });
    setBusy(false);
    if (!res.ok) {
      setErr(res.error ?? 'Could not save portfolio entry.');
      return;
    }
    setTitle('');
    setObservation('');
    setEvidenceUrl('');
    setOpen(false);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <select
            className={`${inputClass} w-auto`}
            value={filterStudentId}
            onChange={(e) => setFilterStudentId(e.target.value)}
          >
            <option value="all">All learners ({pupils.length})</option>
            {pupils.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} (G{p.grade} {p.stream})
              </option>
            ))}
          </select>

          <select
            className={`${inputClass} w-auto`}
            value={filterArea}
            onChange={(e) => setFilterArea(e.target.value)}
          >
            <option value="all">All learning areas</option>
            {areas.map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
        </div>

        {canEdit && (
          <Button size="sm" onClick={() => { setErr(''); setOpen(true); }}>
            + Add Portfolio Evidence
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map((entry) => {
          const st = studentMap.get(entry.studentId);
          const strand = entry.strandId ? strandMap.get(entry.strandId) : undefined;
          return (
            <div key={entry.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <StatusLabel severity="green">{entry.evidenceType}</StatusLabel>
                    <span className="text-xs font-medium text-slate-500">{entry.learningArea}</span>
                    {strand && (
                      <span className="text-xs text-slate-400">· {strand.name}</span>
                    )}
                  </div>
                  <h4 className="text-sm font-semibold text-slate-900 mt-1">{entry.title}</h4>
                  <p className="text-xs text-slate-500">
                    {st ? `${st.name} (${st.admissionNumber} · Grade ${st.grade} ${st.stream})` : 'Learner'} · {entry.term} {entry.year}
                  </p>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => void deletePortfolioEntry(entry.id)}
                    className="text-xs text-slate-400 hover:text-red-600"
                  >
                    Remove
                  </button>
                )}
              </div>

              {entry.observation && (
                <p className="text-xs text-slate-700 bg-slate-50 rounded-lg p-2.5 leading-relaxed">
                  {entry.observation}
                </p>
              )}

              <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
                <span>
                  Recorded {formatDateDDMMYYYY(entry.createdAt.slice(0, 10))}
                  {entry.recordedBy ? ` by ${entry.recordedBy}` : ''}
                </span>
                {entry.evidenceUrl && (
                  <a
                    href={entry.evidenceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#132A4A] underline font-medium"
                  >
                    View attachment
                  </a>
                )}
              </div>
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="col-span-full bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            No portfolio evidence entries yet. Add observations, project links, or photos per strand.
          </div>
        )}
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Add Learner Portfolio Evidence"
      >
        <div className="space-y-3">
          {err && <p className="text-xs text-red-600">{err}</p>}
          <Field label="Learner">
            <select
              className={inputClass}
              value={studentId || pupils[0]?.id || ''}
              onChange={(e) => setStudentId(e.target.value)}
            >
              {pupils.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.admissionNumber} · G{p.grade} {p.stream})
                </option>
              ))}
            </select>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Learning Area">
              <select
                className={inputClass}
                value={learningArea}
                onChange={(e) => { setLearningArea(e.target.value); setStrandId(''); }}
              >
                {areas.map((a) => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </select>
            </Field>
            <Field label="Evidence Type">
              <select
                className={inputClass}
                value={evidenceType}
                onChange={(e) => setEvidenceType(e.target.value as PortfolioEvidenceType)}
              >
                {EVIDENCE_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </Field>
          </div>

          <Field label="Strand (optional)">
            <select
              className={inputClass}
              value={strandId}
              onChange={(e) => setStrandId(e.target.value)}
            >
              <option value="">General / All strands</option>
              {matchingStrands.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </Field>

          <Field label="Title">
            <input
              className={inputClass}
              placeholder="e.g. Fraction model project"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>

          <Field label="Observation / Teacher Reflection">
            <textarea
              className={`${inputClass} min-h-[80px]`}
              placeholder="Describe what the learner demonstrated..."
              value={observation}
              onChange={(e) => setObservation(e.target.value)}
            />
          </Field>

          <Field label="Attachment URL (optional)">
            <input
              className={inputClass}
              placeholder="https://..."
              value={evidenceUrl}
              onChange={(e) => setEvidenceUrl(e.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={busy} onClick={() => void handleSave()}>
              {busy ? 'Saving…' : 'Save Evidence'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
