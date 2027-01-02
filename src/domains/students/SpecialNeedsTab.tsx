import React, { useMemo, useState } from 'react';
import {
  SpecialNeedsRecord,
  SpecialNeedsStatus,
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

const CATEGORIES = [
  'Visual Impairment',
  'Hearing Impairment',
  'Learning Disability',
  'Physical Disability',
  'Speech & Language',
  'Autism Spectrum',
  'Attention / ADHD',
  'Gifted & Talented',
  'Other',
];

const ACCOMMODATIONS = [
  'Extra exam time',
  'Large print',
  'Front-row seating',
  'Reader / Scribe',
  'Braille / Audio',
  'Frequent breaks',
  'Separate quiet room',
];

const STATUS_TONE: Record<SpecialNeedsStatus, 'green' | 'amber' | 'red'> = {
  Active: 'green',
  Monitoring: 'amber',
  Exited: 'red',
};

export const SpecialNeedsTab: React.FC = () => {
  const { state, role, canAccessClass, saveSpecialNeeds, removeSpecialNeeds } = useSchool();
  const canEdit = role === 'Admin' || role === 'Registrar' || role === 'Exams officer' || role === 'Teacher';
  const canDelete = role === 'Admin' || role === 'Registrar';

  const pupils = useMemo(
    () =>
      state.students
        .filter((s) => s.status === 'Active' && canAccessClass(s.grade, s.stream))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [state.students, canAccessClass],
  );
  const pupilMap = useMemo(() => new Map(pupils.map((p) => [p.id, p])), [pupils]);

  const records = useMemo(
    () => state.specialNeeds.filter((sn) => pupilMap.has(sn.studentId)),
    [state.specialNeeds, pupilMap],
  );

  const [open, setOpen] = useState(false);
  const [studentId, setStudentId] = useState('');
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [accommodations, setAccommodations] = useState<string[]>(['Extra exam time']);
  const [extraTimeMinutes, setExtraTimeMinutes] = useState(15);
  const [iepGoals, setIepGoals] = useState('');
  const [supportStrategies, setSupportStrategies] = useState('');
  const [reviewDate, setReviewDate] = useState('');
  const [status, setStatus] = useState<SpecialNeedsStatus>('Active');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const openEditor = (existing?: SpecialNeedsRecord) => {
    setErr('');
    if (existing) {
      setStudentId(existing.studentId);
      setCategory(existing.category);
      setAccommodations(existing.accommodations);
      setExtraTimeMinutes(existing.extraTimeMinutes);
      setIepGoals(existing.iepGoals);
      setSupportStrategies(existing.supportStrategies);
      setReviewDate(existing.reviewDate);
      setStatus(existing.status);
    } else {
      setStudentId(pupils[0]?.id ?? '');
      setCategory(CATEGORIES[0]);
      setAccommodations(['Extra exam time']);
      setExtraTimeMinutes(15);
      setIepGoals('');
      setSupportStrategies('');
      setReviewDate('');
      setStatus('Active');
    }
    setOpen(true);
  };

  const toggleAcc = (acc: string) => {
    setAccommodations((prev) => (prev.includes(acc) ? prev.filter((x) => x !== acc) : [...prev, acc]));
  };

  const handleSave = async () => {
    const sid = studentId || pupils[0]?.id;
    if (!sid) return;
    setBusy(true);
    setErr('');
    const res = await saveSpecialNeeds(sid, {
      category,
      accommodations,
      extraTimeMinutes,
      iepGoals: iepGoals.trim(),
      supportStrategies: supportStrategies.trim(),
      reviewDate,
      status,
    });
    setBusy(false);
    if (!res.ok) {
      setErr(res.error ?? 'Could not save IEP record.');
      return;
    }
    setOpen(false);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Special Needs & IEP Compliance ({records.length})
          </h3>
          <p className="text-xs text-slate-500">
            Tracks accommodations (extra exam time, large print, seating) and Individualized Education Plans visible to class/subject teachers and the Exams Officer.
          </p>
        </div>
        {canEdit && (
          <Button size="sm" onClick={() => openEditor()}>
            + Add / Update IEP
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {records.map((rec) => {
          const st = pupilMap.get(rec.studentId);
          return (
            <div key={rec.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-semibold text-slate-900">{st?.name ?? 'Learner'}</h4>
                    <StatusLabel severity={STATUS_TONE[rec.status]}>{rec.status}</StatusLabel>
                  </div>
                  <p className="text-xs text-slate-500">
                    {st ? `${st.admissionNumber} · Grade ${st.grade} ${st.stream}` : ''} · {rec.category}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openEditor(rec)}
                      className="text-xs text-[#132A4A] font-medium hover:underline"
                    >
                      Edit
                    </button>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => void removeSpecialNeeds(rec.studentId)}
                      className="text-xs text-slate-400 hover:text-red-600"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {rec.extraTimeMinutes > 0 && (
                  <StatusLabel severity="amber">+{rec.extraTimeMinutes} min exam time</StatusLabel>
                )}
                {rec.accommodations.map((acc) => (
                  <span key={acc} className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-medium">
                    {acc}
                  </span>
                ))}
              </div>

              {rec.iepGoals && (
                <div className="text-xs text-slate-700 bg-slate-50 rounded-lg p-2.5">
                  <span className="font-semibold text-slate-900">IEP Goals: </span>
                  {rec.iepGoals}
                </div>
              )}

              {rec.supportStrategies && (
                <div className="text-xs text-slate-600">
                  <span className="font-semibold text-slate-800">Support Strategies: </span>
                  {rec.supportStrategies}
                </div>
              )}

              <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1 border-t border-slate-100">
                <span>Review date: {rec.reviewDate ? formatDateDDMMYYYY(rec.reviewDate) : 'Not set'}</span>
                <span>Updated by {rec.updatedBy || 'Staff'}</span>
              </div>
            </div>
          );
        })}

        {records.length === 0 && (
          <div className="col-span-full bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            No special needs or IEP records logged yet.
          </div>
        )}
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Special Needs & IEP Record"
      >
        <div className="space-y-3">
          {err && <p className="text-xs text-red-600">{err}</p>}
          <Field label="Learner">
            <select className={inputClass} value={studentId} onChange={(e) => setStudentId(e.target.value)}>
              {pupils.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.admissionNumber} · G{p.grade} {p.stream})
                </option>
              ))}
            </select>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Category">
              <select className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Status">
              <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as SpecialNeedsStatus)}>
                <option value="Active">Active</option>
                <option value="Monitoring">Monitoring</option>
                <option value="Exited">Exited</option>
              </select>
            </Field>
          </div>

          <Field label="Accommodations">
            <div className="flex flex-wrap gap-1.5 pt-1">
              {ACCOMMODATIONS.map((acc) => {
                const picked = accommodations.includes(acc);
                return (
                  <button
                    key={acc}
                    type="button"
                    onClick={() => toggleAcc(acc)}
                    className={`px-2.5 py-1 rounded-md text-xs border ${
                      picked
                        ? 'bg-[#132A4A] text-white border-[#132A4A]'
                        : 'bg-white text-slate-600 border-slate-200'
                    }`}
                  >
                    {acc}
                  </button>
                );
              })}
            </div>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Extra Exam Time (minutes)">
              <input
                type="number"
                min={0}
                max={180}
                className={inputClass}
                value={extraTimeMinutes}
                onChange={(e) => setExtraTimeMinutes(Number(e.target.value) || 0)}
              />
            </Field>
            <Field label="Next IEP Review Date">
              <input type="date" className={inputClass} value={reviewDate} onChange={(e) => setReviewDate(e.target.value)} />
            </Field>
          </div>

          <Field label="IEP Goals">
            <textarea
              className={inputClass}
              placeholder="Measurable learning & accessibility goals..."
              value={iepGoals}
              onChange={(e) => setIepGoals(e.target.value)}
            />
          </Field>

          <Field label="Classroom & Exam Support Strategies">
            <textarea
              className={inputClass}
              placeholder="e.g. Seat in front row, provide 18pt font exam papers..."
              value={supportStrategies}
              onChange={(e) => setSupportStrategies(e.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={busy} onClick={() => void handleSave()}>
              {busy ? 'Saving…' : 'Save IEP'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
