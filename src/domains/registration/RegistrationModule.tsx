import React, { useMemo, useState, useEffect } from 'react';
import { Check, AlertTriangle, WifiOff } from 'lucide-react';
import {
  AttendanceMark,
  GradeLevel,
  KemisStatus,
  RegisterEntry,
  RegisterSubmission,
  StreamName,
  StudentStatus,
  formatDateDDMMYYYY,
  formatTimeEAT,
  getTodayISO,
  toClassRecord,
  useSchool,
} from '../../data/schoolData';
import {
  Button,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  SearchInput,
  SegmentedTabs,
  StatusLabel,
  inputClass,
} from '../../components/ui';

type TabId = 'admit' | 'records' | 'register' | 'kemis';

const LESSONS = [
  'Lesson 1 (08:00)',
  'Lesson 2 (08:40)',
  'Lesson 3 (09:40)',
  'Lesson 4 (10:20)',
  'Lesson 5 (11:30)',
  'Lesson 6 (14:00)',
];

export const RegistrationModule: React.FC = () => {
  const {
    state,
    role,
    isOffline,
    activeTeacherId,
    canAccessClass,
    admitStudent,
    updateStudentStatus,
    updateStreamCapacity,
    updateKemisRecord,
    submitClassRegister,
    updateSameDayRegister,
    adminCorrectRegister,
  } = useSchool();

  const canAdmit = role === 'Admin' || role === 'Registrar';
  const canTakeRegister = role === 'Admin' || role === 'Teacher';
  const canViewKemis = role === 'Admin' || role === 'Registrar';

  const tabs = useMemo(() => {
    const t: { id: TabId; label: string; count?: number }[] = [];
    if (canAdmit) t.push({ id: 'admit', label: 'Admissions' });
    t.push({
      id: 'records',
      label: 'Class Records',
      count: state.students.filter((s) => s.status === 'Active').length,
    });
    if (canTakeRegister) t.push({ id: 'register', label: 'Class Register' });
    if (canViewKemis) {
      const pendingUpi = state.students.filter((s) => !s.kemis.upi).length;
      t.push({ id: 'kemis', label: 'KEMIS', count: pendingUpi });
    }
    return t;
  }, [canAdmit, canTakeRegister, canViewKemis, state.students]);

  const defaultTab: TabId = role === 'Teacher' ? 'register' : canAdmit ? 'admit' : 'records';
  const [activeTab, setActiveTab] = useState<TabId>(defaultTab);
  const currentTab: TabId = tabs.some((t) => t.id === activeTab) ? activeTab : tabs[0].id;

  // --- TAB 1: ADMISSIONS ---
  const [admitName, setAdmitName] = useState('');
  const [admitGrade, setAdmitGrade] = useState<GradeLevel>(1);
  const [passedInterview, setPassedInterview] = useState(false);
  const [overflowStream, setOverflowStream] = useState<StreamName>('Blue');
  const [admitMessage, setAdmitMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const gradeStreamStatus = useMemo(() => {
    return state.streams
      .filter((sc) => sc.grade === admitGrade)
      .map((sc) => {
        const activeCount = state.students.filter(
          (st) => st.grade === admitGrade && st.stream === sc.stream && st.status === 'Active',
        ).length;
        const freeSpots = Math.max(0, sc.capacity - activeCount);
        return { ...sc, activeCount, freeSpots };
      });
  }, [state.streams, state.students, admitGrade]);

  const allFull = gradeStreamStatus.every((s) => s.freeSpots === 0);
  const recommendedStream = allFull
    ? null
    : [...gradeStreamStatus].sort((a, b) => a.activeCount - b.activeCount)[0];

  const handleAdmit = (overrideOverflow = false) => {
    const res = admitStudent({
      name: admitName,
      grade: admitGrade,
      passedInterview,
      overrideOverflow,
      forcedStream: overrideOverflow ? overflowStream : undefined,
    });
    if (!res.ok) {
      setAdmitMessage({ type: 'err', text: res.error ?? 'Could not admit student.' });
      return;
    }
    setAdmitMessage({
      type: 'ok',
      text: `Admitted ${res.student!.name} · Admission No. ${res.student!.admissionNumber} · Assigned to Grade ${res.student!.grade} ${res.student!.stream}.`,
    });
    setAdmitName('');
    setPassedInterview(false);
  };

  // --- TAB 2: STRICT CLASS RECORDS ---
  const [recGrade, setRecGrade] = useState<'All' | GradeLevel>('All');
  const [recStream, setRecStream] = useState<'All' | StreamName>('All');
  const [recQuery, setRecQuery] = useState('');

  // Teacher sees only their assigned classes in Class Records too
  const activeTeacher = state.teachers.find((t) => t.id === activeTeacherId);
  const classRecords = useMemo(() => {
    const q = recQuery.trim().toLowerCase();
    return state.students
      .filter((s) => {
        if (!canAccessClass(s.grade, s.stream)) return false;
        if (recGrade !== 'All' && s.grade !== recGrade) return false;
        if (recStream !== 'All' && s.stream !== recStream) return false;
        if (q && !s.name.toLowerCase().includes(q) && !s.admissionNumber.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .map(toClassRecord);
  }, [state.students, canAccessClass, recGrade, recStream, recQuery]);

  // --- TAB 3: TEACHER CLASS REGISTER ---
  const allowedClasses = useMemo(() => {
    if (role === 'Admin') {
      return state.streams.map((s) => ({ grade: s.grade, stream: s.stream }));
    }
    return activeTeacher?.assignedClasses ?? [];
  }, [role, state.streams, activeTeacher]);

  const [chosenClass, setRegClassKey] = useState('');
  const classKeys = allowedClasses.map((c) => `${c.grade}-${c.stream}`);
  const regClassKey = classKeys.includes(chosenClass) ? chosenClass : classKeys[0] ?? '';
  const [regLesson, setRegLesson] = useState(LESSONS[0]);
  const [regMarks, setRegMarks] = useState<Record<string, AttendanceMark>>({});
  const [regBanner, setRegBanner] = useState<{ text: string; offline: boolean; error?: boolean } | null>(null);
  // Marks belong to one class and lesson, so a change of teacher or class starts fresh
  useEffect(() => {
    setRegMarks({});
    setRegBanner(null);
  }, [regClassKey, regLesson, activeTeacherId]);

  const [selectedGradeStr, selectedStreamStr] = regClassKey.split('-');
  const selGrade = Number(selectedGradeStr) as GradeLevel;
  const selStream = (selectedStreamStr as StreamName) || 'Blue';

  const registerStudents = useMemo(
    () =>
      state.students
        .filter((s) => s.grade === selGrade && s.stream === selStream && s.status === 'Active')
        .sort((a, b) => a.admissionNumber.localeCompare(b.admissionNumber)),
    [state.students, selGrade, selStream],
  );

  const getMark = (adm: string): AttendanceMark => regMarks[adm] ?? 'Present';

  const handleMark = (adm: string, status: AttendanceMark) => {
    setRegMarks((prev) => ({ ...prev, [adm]: status }));
  };

  const handleSubmitRegister = () => {
    const entries: RegisterEntry[] = registerStudents.map((s) => ({
      admissionNumber: s.admissionNumber,
      studentName: s.name,
      status: getMark(s.admissionNumber),
    }));
    const res = submitClassRegister({
      grade: selGrade,
      stream: selStream,
      lesson: regLesson,
      date: getTodayISO(),
      entries,
    });
    if (!res.ok) {
      setRegBanner({ text: res.error ?? 'Could not submit.', offline: false, error: true });
      return;
    }
    setRegBanner({
      text: res.savedOffline
        ? `Saved offline, will sync — Grade ${selGrade} ${selStream} · ${regLesson}.`
        : `Register submitted — Grade ${selGrade} ${selStream} · ${regLesson}.`,
      offline: res.savedOffline,
    });
  };

  // History editing (same-day teacher edit OR admin-only correction with reason)
  const [editingSub, setEditingSub] = useState<RegisterSubmission | null>(null);
  const [editEntries, setEditEntries] = useState<RegisterEntry[]>([]);
  const [correctionReason, setCorrectionReason] = useState('');
  const [editError, setEditError] = useState('');

  const openEditSubmission = (sub: RegisterSubmission) => {
    setEditingSub(sub);
    setEditEntries(sub.entries.map((e) => ({ ...e })));
    setCorrectionReason('');
    setEditError('');
  };

  const saveEditSubmission = () => {
    if (!editingSub) return;
    const isToday = editingSub.date === getTodayISO();
    if (isToday) {
      const res = updateSameDayRegister(editingSub.id, editEntries);
      if (!res.ok) {
        setEditError(res.error ?? 'Could not update.');
        return;
      }
      setEditingSub(null);
    } else {
      const res = adminCorrectRegister(editingSub.id, editEntries, correctionReason);
      if (!res.ok) {
        setEditError(res.error ?? 'Correction failed.');
        return;
      }
      setEditingSub(null);
    }
  };

  // Visible submissions for history
  const visibleSubmissions = useMemo(() => {
    if (role === 'Admin') return state.registerSubmissions;
    return state.registerSubmissions.filter((sub) =>
      allowedClasses.some((c) => c.grade === sub.grade && c.stream === sub.stream),
    );
  }, [state.registerSubmissions, role, allowedClasses]);

  // --- TAB 4: KEMIS (Registrar & Admin only) ---
  const [kemisFilter, setKemisFilter] = useState<'All' | 'No UPI' | KemisStatus>('All');
  const [kemisQuery, setKemisQuery] = useState('');
  const [editingKemisAdm, setEditingKemisAdm] = useState<string | null>(null);
  const [kemisDraft, setKemisDraft] = useState<{
    upi: string;
    status: KemisStatus;
    dateRegistered: string;
    note: string;
  }>({ upi: '', status: 'Not registered', dateRegistered: '', note: '' });

  const noUpiStudents = useMemo(
    () => state.students.filter((s) => !s.kemis.upi),
    [state.students],
  );

  const filteredKemis = useMemo(() => {
    const q = kemisQuery.trim().toLowerCase();
    return state.students.filter((s) => {
      if (kemisFilter === 'No UPI' && s.kemis.upi) return false;
      if (
        kemisFilter !== 'All' &&
        kemisFilter !== 'No UPI' &&
        s.kemis.status !== kemisFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.admissionNumber.toLowerCase().includes(q) ||
        s.kemis.upi.toLowerCase().includes(q)
      );
    });
  }, [state.students, kemisFilter, kemisQuery]);

  const openKemisEdit = (adm: string) => {
    const stu = state.students.find((s) => s.admissionNumber === adm);
    if (!stu) return;
    setEditingKemisAdm(adm);
    setKemisDraft({
      upi: stu.kemis.upi,
      status: stu.kemis.status,
      dateRegistered: stu.kemis.dateRegistered || getTodayISO(),
      note: stu.kemis.note,
    });
  };

  const saveKemis = () => {
    if (!editingKemisAdm) return;
    updateKemisRecord(editingKemisAdm, {
      upi: kemisDraft.upi.trim(),
      status: kemisDraft.status,
      dateRegistered: kemisDraft.status === 'Not registered' ? '' : kemisDraft.dateRegistered,
      note: kemisDraft.note.trim(),
    });
    setEditingKemisAdm(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Class Registration"
        subtitle={
          role === 'Teacher'
            ? `Assigned classes for ${activeTeacher?.name ?? 'Teacher'}`
            : 'Admissions, strict class records, lesson register, and KEMIS tracking'
        }
        domain="registration"
      />

      <SegmentedTabs
        tabs={tabs}
        active={currentTab}
        onChange={(id) => setActiveTab(id as TabId)}
      />

      {/* ================= TAB 1: ADMISSIONS ================= */}
      {currentTab === 'admit' && canAdmit && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
          <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-[#0C1C33]">New student admission</h2>
              <p className="text-[13px] text-slate-600 mt-0.5">
                Enter student name and grade only. Stream placement and admission number are assigned automatically.
              </p>
            </div>

            <Field label="Student full name">
              <input
                type="text"
                value={admitName}
                onChange={(e) => {
                  setAdmitName(e.target.value);
                  setAdmitMessage(null);
                }}
                placeholder="e.g. Joy Muthoni Njoroge"
                className={inputClass}
              />
            </Field>

            <Field label="Grade">
              <select
                value={admitGrade}
                onChange={(e) => {
                  setAdmitGrade(Number(e.target.value) as GradeLevel);
                  setAdmitMessage(null);
                }}
                className={inputClass}
              >
                {([1, 2, 3, 4, 5, 6] as GradeLevel[]).map((g) => (
                  <option key={g} value={g}>
                    Grade {g}
                  </option>
                ))}
              </select>
            </Field>

            <label className="flex items-start gap-3 p-3.5 bg-[#F6F7F9] border border-slate-200 rounded-lg cursor-pointer min-h-[48px]">
              <input
                type="checkbox"
                checked={passedInterview}
                onChange={(e) => setPassedInterview(e.target.checked)}
                className="w-5 h-5 mt-0.5 accent-[#132A4A] rounded cursor-pointer shrink-0"
              />
              <span className="text-sm text-slate-800">
                Student passed admission interview
              </span>
            </label>

            {allFull && (
              <div className="p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-xl space-y-3">
                <div className="flex items-start gap-2.5 text-[#B91C1C]">
                  <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold">No spots in Grade {admitGrade}</p>
                    <p className="text-[13px] mt-0.5 text-[#991B1B]">
                      Every stream in Grade {admitGrade} is at capacity. You can place on overflow by expanding a stream by 1 spot, or choose another grade.
                    </p>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                  <select
                    value={overflowStream}
                    onChange={(e) => setOverflowStream(e.target.value as StreamName)}
                    className="min-h-[44px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-medium"
                  >
                    <option value="Blue">Expand Grade {admitGrade} Blue (+1 spot)</option>
                    <option value="Yellow">Expand Grade {admitGrade} Yellow (+1 spot)</option>
                  </select>
                  <Button
                    variant="accent"
                    onClick={() => handleAdmit(true)}
                  >
                    Approve overflow &amp; admit
                  </Button>
                </div>
              </div>
            )}

            {!allFull && (
              <Button variant="primary" onClick={() => handleAdmit(false)} className="w-full sm:w-auto">
                Admit student &amp; assign {recommendedStream ? `Grade ${admitGrade} ${recommendedStream.stream}` : ''}
              </Button>
            )}

            {admitMessage && (
              <div
                className={`p-3.5 rounded-lg text-sm font-medium ${
                  admitMessage.type === 'ok'
                    ? 'bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]'
                    : 'bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]'
                }`}
              >
                {admitMessage.text}
              </div>
            )}
          </div>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-[#0C1C33]">
                Grade {admitGrade} stream availability
              </h3>
              <p className="text-[13px] text-slate-500 mt-0.5">
                Auto-assigns to the stream with fewer active students.
              </p>
            </div>
            <div className="space-y-3">
              {gradeStreamStatus.map((sc) => {
                const isRec = recommendedStream?.id === sc.id;
                const full = sc.freeSpots === 0;
                const pct = Math.min(100, Math.round((sc.activeCount / sc.capacity) * 100));
                return (
                  <div
                    key={sc.id}
                    className={`p-4 rounded-lg border ${
                      isRec ? 'border-[#1B3A61] bg-[#F0F4F8]' : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-sm font-semibold text-[#0C1C33]">
                        Grade {sc.grade} {sc.stream}
                      </p>
                      <span className="font-mono tabular-nums text-sm font-semibold text-[#0C1C33]">
                        {sc.activeCount}/{sc.capacity}
                      </span>
                    </div>
                    <div className="mt-2 h-2 bg-slate-200 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${full ? 'bg-[#B91C1C]' : isRec ? 'bg-[#132A4A]' : 'bg-[#64748B]'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[12px]">
                      <StatusLabel severity={full ? 'red' : sc.freeSpots <= 2 ? 'amber' : 'green'}>
                        {full ? 'No spots' : `${sc.freeSpots} spot${sc.freeSpots === 1 ? '' : 's'} free`}
                      </StatusLabel>
                      {isRec && <span className="font-medium text-[#1B3A61]">Next auto-assign</span>}
                    </div>
                    {role === 'Admin' && (
                      <div className="mt-3 pt-2.5 border-t border-slate-200/80 flex items-center justify-between text-[12px]">
                        <span className="text-slate-500">Adjust capacity</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => updateStreamCapacity(sc.grade, sc.stream, Math.max(sc.activeCount, sc.capacity - 1))}
                            className="px-2.5 py-1 border border-slate-300 rounded bg-white cursor-pointer"
                          >
                            -1
                          </button>
                          <button
                            type="button"
                            onClick={() => updateStreamCapacity(sc.grade, sc.stream, sc.capacity + 1)}
                            className="px-2.5 py-1 border border-slate-300 rounded bg-white cursor-pointer"
                          >
                            +1
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="text-[12px] text-slate-500 pt-2 border-t border-slate-100">
              Tip: Select <strong>Grade 2</strong> to preview the “No spots” registrar workflow (both streams are 10/10).
            </p>
          </div>
        </div>
      )}

      {/* ================= TAB 2: STRICT CLASS RECORDS ================= */}
      {currentTab === 'records' && (
        <div className="space-y-4">
          <div className="p-3.5 bg-[#F0F4F8] border border-[#D9E2EC] rounded-lg text-[13px] text-[#132A4A]">
            Class record view shows strictly: admission number, name, grade and stream, year and term, and enrolment status. No fee, guardian, health, discipline, mark, UPI, or KEMIS fields are displayed here.
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <SearchInput
              value={recQuery}
              onChange={setRecQuery}
              placeholder="Search name or admission number..."
              className="flex-1"
            />
            <select
              value={recGrade}
              onChange={(e) => setRecGrade(e.target.value === 'All' ? 'All' : (Number(e.target.value) as GradeLevel))}
              className="min-h-[44px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-medium sm:w-36"
            >
              <option value="All">All grades</option>
              {[1, 2, 3, 4, 5, 6].map((g) => (
                <option key={g} value={g}>Grade {g}</option>
              ))}
            </select>
            <select
              value={recStream}
              onChange={(e) => setRecStream(e.target.value as 'All' | StreamName)}
              className="min-h-[44px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-medium sm:w-36"
            >
              <option value="All">All streams</option>
              <option value="Blue">Blue</option>
              <option value="Yellow">Yellow</option>
            </select>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
                    <th className="py-3 px-4 whitespace-nowrap">Admission No.</th>
                    <th className="py-3 px-4 whitespace-nowrap">Name</th>
                    <th className="py-3 px-4 whitespace-nowrap">Grade &amp; Stream</th>
                    <th className="py-3 px-4 whitespace-nowrap">Year &amp; Term</th>
                    <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[14px]">
                  {classRecords.map((rec) => (
                    <tr key={rec.admissionNumber} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono tabular-nums text-[13px] font-medium text-[#132A4A] whitespace-nowrap">
                        {rec.admissionNumber}
                      </td>
                      <td className="py-3 px-4 font-medium text-[#0C1C33] whitespace-nowrap">
                        {rec.name}
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        Grade {rec.grade} {rec.stream}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[13px] text-slate-600 whitespace-nowrap">
                        {rec.year} · {rec.term}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {canAdmit ? (
                          <select
                            value={rec.status}
                            onChange={(e) => updateStudentStatus(rec.admissionNumber, e.target.value as StudentStatus)}
                            className={`min-h-[36px] px-2.5 py-1 bg-white border border-slate-200 rounded-md text-[13px] font-medium cursor-pointer ${
                              rec.status === 'Active'
                                ? 'text-[#15803D]'
                                : rec.status === 'Transferred out'
                                  ? 'text-[#B45309]'
                                  : 'text-[#B91C1C]'
                            }`}
                          >
                            <option value="Active">Active</option>
                            <option value="Transferred out">Transferred out</option>
                            <option value="Withdrawn">Withdrawn</option>
                          </select>
                        ) : (
                          <StatusLabel
                            severity={
                              rec.status === 'Active'
                                ? 'green'
                                : rec.status === 'Transferred out'
                                  ? 'amber'
                                  : 'red'
                            }
                          >
                            {rec.status}
                          </StatusLabel>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 3: TEACHER CLASS REGISTER ================= */}
      {currentTab === 'register' && canTakeRegister && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Field label="Class &amp; stream">
                <select
                  value={regClassKey}
                  onChange={(e) => setRegClassKey(e.target.value)}
                  className={inputClass}
                >
                  {allowedClasses.map((c) => (
                    <option key={`${c.grade}-${c.stream}`} value={`${c.grade}-${c.stream}`}>
                      Grade {c.grade} {c.stream}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Lesson">
                <select
                  value={regLesson}
                  onChange={(e) => setRegLesson(e.target.value)}
                  className={inputClass}
                >
                  {LESSONS.map((l) => (
                    <option key={l} value={l}>{l}</option>
                  ))}
                </select>
              </Field>
              <Field label="Date">
                <div className={`${inputClass} flex items-center bg-slate-50 font-mono tabular-nums text-slate-700`}>
                  {formatDateDDMMYYYY(getTodayISO())}
                </div>
              </Field>
            </div>

            {regBanner && (
              <div
                className={`p-3.5 rounded-lg text-sm font-medium flex items-center gap-2 ${
                  regBanner.error
                    ? 'bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]'
                    : regBanner.offline
                    ? 'bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A]'
                    : 'bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]'
                }`}
              >
                {regBanner.error ? <AlertTriangle className="w-4 h-4 shrink-0" /> : regBanner.offline ? <WifiOff className="w-4 h-4 shrink-0" /> : <Check className="w-4 h-4 shrink-0" />}
                <span>{regBanner.text}</span>
              </div>
            )}

            <div className="divide-y divide-slate-100 border-t border-slate-200">
              {registerStudents.length === 0 && (
                <p className="py-4 text-sm text-slate-600">
                  {allowedClasses.length === 0
                    ? 'No classes are assigned to you. Ask an Admin to add you on the Teachers screen.'
                    : 'This class has no active pupils yet.'}
                </p>
              )}
              {registerStudents.map((stu) => {
                const current = getMark(stu.admissionNumber);
                return (
                  <div
                    key={stu.admissionNumber}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-mono tabular-nums font-semibold text-[#132A4A]">
                        {stu.admissionNumber}
                      </p>
                      <p className="text-[15px] font-medium text-[#0C1C33] truncate">{stu.name}</p>
                    </div>
                    <div className="grid grid-cols-3 gap-2 sm:flex sm:gap-2 shrink-0">
                      {(['Present', 'Absent', 'Late'] as AttendanceMark[]).map((mark) => {
                        const selected = current === mark;
                        const activeCls =
                          mark === 'Present'
                            ? 'bg-[#15803D] text-white border-[#15803D]'
                            : mark === 'Absent'
                              ? 'bg-[#B91C1C] text-white border-[#B91C1C]'
                              : 'bg-[#B45309] text-white border-[#B45309]';
                        return (
                          <button
                            key={mark}
                            type="button"
                            onClick={() => handleMark(stu.admissionNumber, mark)}
                            className={`min-h-[44px] px-4 rounded-lg text-[13px] font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                              selected
                                ? activeCls
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            {mark}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <p className="text-[13px] font-mono tabular-nums text-slate-600">
                Present: {registerStudents.filter((s) => getMark(s.admissionNumber) === 'Present').length} ·
                Absent: {registerStudents.filter((s) => getMark(s.admissionNumber) === 'Absent').length} ·
                Late: {registerStudents.filter((s) => getMark(s.admissionNumber) === 'Late').length}
              </p>
              <Button variant={isOffline ? 'accent' : 'primary'} onClick={handleSubmitRegister} disabled={registerStudents.length === 0}>
                {isOffline ? 'Save offline (will sync)' : 'Submit class register'}
              </Button>
            </div>
          </div>

          {/* Submitted Register History */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-base font-semibold text-[#0C1C33]">Submitted registers</h3>
              <p className="text-[13px] text-slate-500 mt-0.5">
                Teachers can edit only same-day registers. Previous-day corrections require Admin and a written reason.
              </p>
            </div>
            {visibleSubmissions.length === 0 ? (
              <div className="p-6">
                <EmptyState title="No registers submitted yet" description="Submit a lesson register above to see it listed here." />
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {visibleSubmissions.map((sub) => {
                  const isToday = sub.date === getTodayISO();
                  const canEdit = isToday || role === 'Admin';
                  const present = sub.entries.filter((e) => e.status === 'Present').length;
                  const absent = sub.entries.filter((e) => e.status === 'Absent').length;
                  const late = sub.entries.filter((e) => e.status === 'Late').length;
                  return (
                    <div key={sub.id} className="px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 text-[14px] font-semibold text-[#0C1C33]">
                          <span>Grade {sub.grade} {sub.stream}</span>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span>{sub.lesson}</span>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="font-mono tabular-nums text-[13px] font-medium text-slate-600">
                            {formatDateDDMMYYYY(sub.date)}
                          </span>
                        </div>
                        <p className="mt-1 text-[13px] text-slate-600 font-mono tabular-nums">
                          {sub.teacherName} · {formatTimeEAT(sub.submittedAt)} · P:{present} A:{absent} L:{late}
                          {sub.syncStatus === 'pending_offline' && (
                            <span className="ml-2 text-[#B45309] font-sans font-medium">
                              · Saved offline, will sync
                            </span>
                          )}
                        </p>
                        {sub.corrections.length > 0 && (
                          <p className="mt-1 text-[12px] text-[#1B3A61]">
                            Last admin correction: {sub.corrections[0].reason} ({sub.corrections[0].correctedBy})
                          </p>
                        )}
                      </div>
                      <div className="shrink-0">
                        {canEdit ? (
                          <Button variant="secondary" size="sm" onClick={() => openEditSubmission(sub)}>
                            {isToday ? 'Edit register' : 'Admin correction'}
                          </Button>
                        ) : (
                          <span className="text-[12px] text-slate-500">Locked (admin only)</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <Modal
            open={Boolean(editingSub)}
            onClose={() => setEditingSub(null)}
            title={
              editingSub?.date === getTodayISO()
                ? `Edit register · Grade ${editingSub?.grade} ${editingSub?.stream}`
                : `Admin correction · ${editingSub ? formatDateDDMMYYYY(editingSub.date) : ''}`
            }
          >
            {editingSub && (
              <div className="space-y-4">
                {editingSub.date !== getTodayISO() && (
                  <Field label="Reason for previous-day correction (required)">
                    <textarea
                      rows={2}
                      value={correctionReason}
                      onChange={(e) => setCorrectionReason(e.target.value)}
                      placeholder="Explain why this earlier register is being corrected..."
                      className={inputClass}
                    />
                  </Field>
                )}
                {editError && (
                  <p className="text-sm font-medium text-[#B91C1C]">{editError}</p>
                )}
                <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto border border-slate-200 rounded-lg">
                  {editEntries.map((entry, idx) => (
                    <div key={entry.admissionNumber} className="p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[12px] font-mono tabular-nums text-slate-500">{entry.admissionNumber}</p>
                        <p className="text-sm font-medium text-[#0C1C33] truncate">{entry.studentName}</p>
                      </div>
                      <select
                        value={entry.status}
                        onChange={(e) => {
                          const next = [...editEntries];
                          next[idx] = { ...entry, status: e.target.value as AttendanceMark };
                          setEditEntries(next);
                        }}
                        className="min-h-[40px] px-2.5 border border-slate-300 rounded-lg text-[13px] font-medium"
                      >
                        <option value="Present">Present</option>
                        <option value="Absent">Absent</option>
                        <option value="Late">Late</option>
                      </select>
                    </div>
                  ))}
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="secondary" onClick={() => setEditingSub(null)}>Cancel</Button>
                  <Button variant="primary" onClick={saveEditSubmission}>Save changes</Button>
                </div>
              </div>
            )}
          </Modal>
        </div>
      )}

      {/* ================= TAB 4: KEMIS (REGISTRAR & ADMIN ONLY) ================= */}
      {currentTab === 'kemis' && canViewKemis && (
        <div className="space-y-5">
          {/* Missing UPI Checklist */}
          {noUpiStudents.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div>
                  <h2 className="text-base font-semibold text-[#0C1C33]">
                    Students missing UPI ({noUpiStudents.length})
                  </h2>
                  <p className="text-[13px] text-slate-500">
                    Click a student to capture their KEMIS UPI and registration date.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {noUpiStudents.slice(0, 9).map((s) => (
                  <button
                    key={s.admissionNumber}
                    type="button"
                    onClick={() => openKemisEdit(s.admissionNumber)}
                    className="text-left p-3 rounded-lg border border-slate-200 hover:border-[#1B3A61] hover:bg-[#F6F7F9] cursor-pointer min-h-[48px]"
                  >
                    <p className="text-[12px] font-mono tabular-nums text-slate-500">{s.admissionNumber}</p>
                    <p className="text-sm font-medium text-[#0C1C33] truncate">{s.name}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3">
            <SearchInput
              value={kemisQuery}
              onChange={setKemisQuery}
              placeholder="Search admission number, name, or UPI..."
              className="flex-1"
            />
            <select
              value={kemisFilter}
              onChange={(e) => setKemisFilter(e.target.value as 'All' | 'No UPI' | KemisStatus)}
              className="min-h-[44px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-medium sm:w-44"
            >
              <option value="All">All statuses</option>
              <option value="No UPI">Missing UPI</option>
              <option value="Registered">Registered</option>
              <option value="Not registered">Not registered</option>
              <option value="Needs fixing">Needs fixing</option>
            </select>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
                    <th className="py-3 px-4 whitespace-nowrap">Admission No.</th>
                    <th className="py-3 px-4 whitespace-nowrap">UPI</th>
                    <th className="py-3 px-4 whitespace-nowrap">KEMIS Status</th>
                    <th className="py-3 px-4 whitespace-nowrap">Date Registered</th>
                    <th className="py-3 px-4">Note</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[13px]">
                  {filteredKemis.slice(0, 40).map((s) => (
                    <tr key={s.admissionNumber} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono tabular-nums font-medium text-[#132A4A] whitespace-nowrap">
                        {s.admissionNumber}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {s.kemis.upi || '—'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusLabel
                          severity={
                            s.kemis.status === 'Registered'
                              ? 'green'
                              : s.kemis.status === 'Needs fixing'
                                ? 'amber'
                                : 'red'
                          }
                        >
                          {s.kemis.status}
                        </StatusLabel>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {formatDateDDMMYYYY(s.kemis.dateRegistered)}
                      </td>
                      <td className="py-3 px-4 text-slate-600 min-w-[200px]">
                        {s.kemis.note || '—'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <Button variant="secondary" size="sm" onClick={() => openKemisEdit(s.admissionNumber)}>
                          Update
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <Modal
            open={Boolean(editingKemisAdm)}
            onClose={() => setEditingKemisAdm(null)}
            title={`Update KEMIS · ${editingKemisAdm ?? ''}`}
          >
            <div className="space-y-4">
              <Field label="UPI">
                <input
                  type="text"
                  value={kemisDraft.upi}
                  onChange={(e) => setKemisDraft({ ...kemisDraft, upi: e.target.value })}
                  placeholder="e.g. KE-2026-501234"
                  className={inputClass}
                />
              </Field>
              <Field label="KEMIS status">
                <select
                  value={kemisDraft.status}
                  onChange={(e) => setKemisDraft({ ...kemisDraft, status: e.target.value as KemisStatus })}
                  className={inputClass}
                >
                  <option value="Not registered">Not registered</option>
                  <option value="Registered">Registered</option>
                  <option value="Needs fixing">Needs fixing</option>
                </select>
              </Field>
              <Field label="Date registered">
                <input
                  type="date"
                  value={kemisDraft.dateRegistered}
                  onChange={(e) => setKemisDraft({ ...kemisDraft, dateRegistered: e.target.value })}
                  className={inputClass}
                />
              </Field>
              <Field label="Note">
                <textarea
                  rows={2}
                  value={kemisDraft.note}
                  onChange={(e) => setKemisDraft({ ...kemisDraft, note: e.target.value })}
                  className={inputClass}
                />
              </Field>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="secondary" onClick={() => setEditingKemisAdm(null)}>Cancel</Button>
                <Button variant="primary" onClick={saveKemis}>Save KEMIS record</Button>
              </div>
            </div>
          </Modal>
        </div>
      )}
    </div>
  );
};
