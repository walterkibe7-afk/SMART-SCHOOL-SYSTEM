import React, { useState } from 'react';
import {
  Teacher,
  TimetableSlot,
  addDaysISO,
  formatDateDDMMYYYY,
  getTodayISO,
  useSchool,
} from '../../data/schoolData';
import {
  Button,
  Field,
  Modal,
  PageHeader,
  SegmentedTabs,
  StatCard,
  StatusLabel,
  inputClass,
} from '../../components/ui';
import { RecordForm, toOptions } from '../../components/ui/RecordForm';
import { DepartmentsTab } from './DepartmentsTab';
import { ClassesTab } from './ClassesTab';
import { TimetableGrid } from './TimetableGrid';
import { SchemesAndLessonsTab } from './SchemesAndLessonsTab';
import { PERIODS } from './schoolDay';

type Tab = 'profiles' | 'departments' | 'classes' | 'timetable' | 'schemes' | 'attendance' | 'leave';

// KICD's learning areas across Grades 1 to 6. The server refuses one the chosen class's grade does not have.
const KICD_SUBJECTS = [
  'English', 'Kiswahili', 'Mathematics', 'Religious Education', 'Environmental Activities', 'Creative Activities',
  'Science and Technology', 'Agriculture', 'Social Studies', 'Creative Arts', 'Indigenous Language',
  'Kenya Sign Language', 'Arabic', 'French', 'German', 'Mandarin', 'Pastoral Programme',
];

export const TeachersDomain: React.FC = () => {
  const { state, role, activeTeacherId, canAccessClass, addRecord, setSubjectTeacher, updateTeacherAttendance, decideLeave, requestLeave, optimizeTimetable } = useSchool();
  const isTeacher = role === 'Teacher';
  // Teachers see only their own profile and leave
  const teachers = isTeacher ? state.teachers.filter((x) => x.id === activeTeacherId) : state.teachers;
  const leaveRequests = isTeacher ? state.leaveRequests.filter((l) => l.teacherId === activeTeacherId) : state.leaveRequests;
  const classes = state.streams.filter((s) => canAccessClass(s.grade, s.stream));
  const teacherOptions = state.teachers.map((x) => ({ value: x.id, label: x.name }));
  const withoutTeacher = classes.filter((s) => !s.classTeacherId).length;
  const leads = (id: string) => state.streams.find((s) => s.classTeacherId === id);
  const [tab, setTab] = useState<Tab>('profiles');
  const [selectedTeacher, setSelectedTeacher] = useState<Teacher | null>(null);
  const [leaveModal, setLeaveModal] = useState(false);
  const [pickedTeacherId, setLvTeacherId] = useState('');
  const lvTeacherId = isTeacher ? activeTeacherId : pickedTeacherId;
  const [lvType, setLvType] = useState<'Sick' | 'Personal' | 'Workshop' | 'Compassionate'>('Personal');
  const [lvStart, setLvStart] = useState(addDaysISO(getTodayISO(), 2));
  const [lvEnd, setLvEnd] = useState(addDaysISO(getTodayISO(), 3));
  const [lvReason, setLvReason] = useState('');

  const present = teachers.filter((t) => t.attendanceToday === 'Present').length;
  const pendingLeaves = leaveRequests.filter((l) => l.status === 'Pending').length;

  const submitLeave = () => {
    const t = state.teachers.find((x) => x.id === lvTeacherId);
    if (!t || !lvReason.trim()) return;
    requestLeave({
      teacherId: t.id,
      teacherName: t.name,
      type: lvType,
      startDate: lvStart,
      endDate: lvEnd,
      reason: lvReason.trim(),
    });
    setLvReason('');
    setLeaveModal(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Teachers"
        subtitle="Staff profiles, class and subject teachers, timetable, attendance, and leave requests"
        domain="teachers"
        action={
          <>
            {role === 'Admin' && (
              <>
                <RecordForm
                  button="Add teacher"
                  title="Add teacher"
                  fields={[
                    { name: 'name', label: 'Full name' },
                    { name: 'roleTitle', label: 'Job title', initial: 'Teacher' },
                    { name: 'staffNumber', label: 'Staff number' },
                    { name: 'tscNumber', label: 'TSC number', optional: true },
                    { name: 'phone', label: 'Phone', optional: true },
                    { name: 'email', label: 'Email', optional: true },
                    { name: 'subjects', label: 'Subjects (comma separated)', optional: true },
                  ]}
                  onSave={({ subjects, ...v }) =>
                    addRecord('teachers', {
                      name: v.name, roleTitle: v.roleTitle, staffNumber: v.staffNumber, tscNumber: v.tscNumber,
                      phone: v.phone, email: v.email,
                      subjects: subjects.split(',').map((x) => x.trim()).filter(Boolean),
                      attendanceToday: 'Present', leaveStatus: 'None',
                    })
                  }
                />
                <RecordForm
                  button="Assign subject"
                  title="Assign a subject teacher"
                  fields={[
                    { name: 'streamId', label: 'Class', type: 'select', options: state.streams.map((s) => ({ value: s.id, label: `Grade ${s.grade} ${s.stream}` })) },
                    { name: 'subject', label: 'Subject', type: 'select', options: toOptions(KICD_SUBJECTS) },
                    { name: 'teacherId', label: 'Teacher', type: 'select', options: teacherOptions },
                  ]}
                  onSave={async (v) => (await setSubjectTeacher(v.streamId, v.subject, v.teacherId)).error}
                />
                <RecordForm
                  button="Add lesson"
                  title="Add timetable lesson"
                  fields={[
                    {
                      name: 'classSubjectId', label: 'Class, subject and teacher', type: 'select',
                      options: state.classSubjects.map((x) => ({
                        value: x.id, label: `Grade ${x.grade} ${x.stream} · ${x.subject} · ${x.teacherName}`,
                      })),
                    },
                    { name: 'day', label: 'Day', type: 'select', options: toOptions(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']) },
                    {
                      name: 'period', label: 'Period', type: 'select',
                      options: PERIODS.map((p) => ({ value: p.start, label: `${p.label} (${p.start} - ${p.end})` })),
                    },
                    { name: 'room', label: 'Room', optional: true },
                  ]}
                  onSave={(v) => {
                    const taught = state.classSubjects.find((x) => x.id === v.classSubjectId);
                    if (!taught) return 'Choose a class and subject.';
                    const clash = state.timetable.some(
                      (s) => s.day === v.day && s.period === v.period &&
                        (s.teacherId === taught.teacherId || (s.grade === taught.grade && s.stream === taught.stream)),
                    );
                    if (clash) return 'That teacher or class already has a lesson then.';
                    return addRecord('timetable', {
                      grade: taught.grade, stream: taught.stream, subject: taught.subject,
                      teacherId: taught.teacherId, teacherName: taught.teacherName,
                      day: v.day as TimetableSlot['day'], period: v.period, room: v.room,
                    });
                  }}
                />
              </>
            )}
            <Button variant="primary" size="sm" disabled={teachers.length === 0} onClick={() => setLeaveModal(true)}>
              Request leave
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total teachers" value={String(teachers.length)} sublabel="TSC registered" />
        <StatCard label="Present today" value={`${present}/${teachers.length}`} severity="green" />
        <StatCard
          label="Classes without a class teacher"
          value={String(withoutTeacher)}
          severity={withoutTeacher > 0 ? 'amber' : 'green'}
        />
        <StatCard label="Pending leave" value={String(pendingLeaves)} severity={pendingLeaves > 0 ? 'amber' : 'green'} />
      </div>

      <SegmentedTabs
        tabs={[
          { id: 'profiles', label: 'Profiles', count: teachers.length },
          { id: 'classes', label: 'Classes', count: classes.length },
          ...(role === 'Admin' ? [{ id: 'departments', label: 'Departments' }] : []),
          { id: 'timetable', label: 'Timetable' },
          { id: 'schemes', label: 'Schemes & Lessons', count: state.schemesOfWork.length },
          ...(isTeacher ? [] : [{ id: 'attendance', label: 'Attendance' }]),
          { id: 'leave', label: 'Leave', count: pendingLeaves },
        ]}
        active={tab}
        onChange={(id) => setTab(id as Tab)}
      />

      {tab === 'profiles' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {teachers.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSelectedTeacher(t)}
              className="text-left bg-white border border-slate-200 hover:border-[#1B3A61] rounded-xl p-5 cursor-pointer transition-colors"
            >
              <p className="text-base font-semibold text-[#0C1C33]">{t.name}</p>
              <p className="text-[13px] text-slate-600 mt-0.5">
                {t.roleTitle}
                {leads(t.id) && ` · Class teacher, Grade ${leads(t.id)!.grade} ${leads(t.id)!.stream}`}
              </p>
              <p className="text-[12px] font-mono tabular-nums text-slate-500 mt-2">
                {t.staffNumber} · {t.tscNumber}
              </p>
              <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-[13px]">
                <span className="text-slate-600 truncate pr-2">{t.subjects.join(', ')}</span>
                <StatusLabel
                  severity={
                    t.attendanceToday === 'Present'
                      ? 'green'
                      : t.attendanceToday === 'Absent'
                        ? 'red'
                        : 'amber'
                  }
                >
                  {t.attendanceToday}
                </StatusLabel>
              </div>
            </button>
          ))}
        </div>
      )}

      {tab === 'classes' && <ClassesTab />}

      {tab === 'departments' && <DepartmentsTab />}

      {tab === 'timetable' && (
        <div className="space-y-4">
          {role === 'Admin' && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Timetable Optimizer</h3>
                <p className="text-xs text-slate-500">
                  Automatically places missing subject lessons into open slots without double-booking teachers or classes.
                </p>
              </div>
              <Button size="sm" onClick={() => void optimizeTimetable()}>
                Auto-Schedule Open Slots
              </Button>
            </div>
          )}
          <TimetableGrid />
        </div>
      )}

      {tab === 'schemes' && <SchemesAndLessonsTab />}

      {tab === 'attendance' && !isTeacher && (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {state.teachers.map((t) => (
            <div key={t.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-[#0C1C33]">{t.name}</p>
                <p className="text-[12px] text-slate-500">{t.roleTitle}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {(['Present', 'Late', 'Absent', 'On Leave'] as Teacher['attendanceToday'][]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => updateTeacherAttendance(t.id, st)}
                    className={`min-h-[40px] px-3 rounded-lg text-[13px] font-medium border cursor-pointer ${
                      t.attendanceToday === st
                        ? 'bg-[#132A4A] text-white border-[#132A4A]'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'leave' && (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {leaveRequests.map((lv) => (
            <div key={lv.id} className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-[#0C1C33]">
                  {lv.teacherName} · {lv.type} leave
                </p>
                <p className="text-[13px] font-mono tabular-nums text-slate-600 mt-0.5">
                  {formatDateDDMMYYYY(lv.startDate)} – {formatDateDDMMYYYY(lv.endDate)}
                </p>
                <p className="text-[13px] text-slate-600 mt-0.5">{lv.reason}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {lv.status === 'Pending' && role === 'Admin' ? (
                  <>
                    <Button size="sm" variant="primary" onClick={() => decideLeave(lv.id, 'Approved')}>Approve</Button>
                    <Button size="sm" variant="secondary" onClick={() => decideLeave(lv.id, 'Rejected')}>Reject</Button>
                  </>
                ) : (
                  <StatusLabel severity={lv.status === 'Approved' ? 'green' : lv.status === 'Rejected' ? 'red' : 'amber'}>
                    {lv.status}
                  </StatusLabel>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={Boolean(selectedTeacher)} onClose={() => setSelectedTeacher(null)} title={selectedTeacher?.name ?? ''}>
        {selectedTeacher && (
          <div className="space-y-3 text-sm">
            <p className="text-slate-600">{selectedTeacher.roleTitle}</p>
            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
              <div><p className="text-[12px] text-slate-500">Staff Number</p><p className="font-mono font-medium">{selectedTeacher.staffNumber}</p></div>
              <div><p className="text-[12px] text-slate-500">TSC Number</p><p className="font-mono font-medium">{selectedTeacher.tscNumber}</p></div>
              <div><p className="text-[12px] text-slate-500">Phone</p><p className="font-mono">{selectedTeacher.phone}</p></div>
              <div><p className="text-[12px] text-slate-500">Email</p><p className="truncate">{selectedTeacher.email}</p></div>
            </div>
            <div className="pt-2 border-t border-slate-100">
              <p className="text-[12px] text-slate-500">Class teacher of</p>
              <p className="font-medium mt-0.5">
                {leads(selectedTeacher.id)
                  ? `Grade ${leads(selectedTeacher.id)!.grade} ${leads(selectedTeacher.id)!.stream}`
                  : 'No class'}
              </p>
              <p className="text-[12px] text-slate-500 mt-3">Teaches</p>
              <ul className="font-medium mt-0.5">
                {state.classSubjects.filter((x) => x.teacherId === selectedTeacher.id).map((x) => (
                  <li key={x.id}>{x.subject}, Grade {x.grade} {x.stream}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={leaveModal} onClose={() => setLeaveModal(false)} title="Submit leave request">
        <div className="space-y-4">
          <Field label="Teacher">
            <select value={lvTeacherId} onChange={(e) => setLvTeacherId(e.target.value)} className={inputClass}>
              {!isTeacher && <option value="">Select…</option>}
              {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
          <Field label="Leave type">
            <select value={lvType} onChange={(e) => setLvType(e.target.value as typeof lvType)} className={inputClass}>
              {['Sick', 'Personal', 'Workshop', 'Compassionate'].map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Start date"><input type="date" value={lvStart} onChange={(e) => setLvStart(e.target.value)} className={inputClass} /></Field>
            <Field label="End date"><input type="date" value={lvEnd} onChange={(e) => setLvEnd(e.target.value)} className={inputClass} /></Field>
          </div>
          <Field label="Reason">
            <textarea rows={2} value={lvReason} onChange={(e) => setLvReason(e.target.value)} className={inputClass} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setLeaveModal(false)}>Cancel</Button>
            <Button variant="primary" onClick={submitLeave}>Submit request</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
