import React, { useState } from 'react';
import {
  Teacher,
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

type Tab = 'profiles' | 'timetable' | 'attendance' | 'leave';

export const TeachersDomain: React.FC = () => {
  const { state, role, updateTeacherAttendance, decideLeave, requestLeave } = useSchool();
  const [tab, setTab] = useState<Tab>('profiles');
  const [selectedTeacher, setSelectedTeacher] = useState<Teacher | null>(null);
  const [leaveModal, setLeaveModal] = useState(false);
  const [lvTeacherId, setLvTeacherId] = useState(state.teachers[0]?.id ?? '');
  const [lvType, setLvType] = useState<'Sick' | 'Personal' | 'Workshop' | 'Compassionate'>('Personal');
  const [lvStart, setLvStart] = useState(addDaysISO(getTodayISO(), 2));
  const [lvEnd, setLvEnd] = useState(addDaysISO(getTodayISO(), 3));
  const [lvReason, setLvReason] = useState('');

  const present = state.teachers.filter((t) => t.attendanceToday === 'Present').length;
  const pendingLeaves = state.leaveRequests.filter((l) => l.status === 'Pending').length;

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
        subtitle="Staff profiles, lesson timetable, attendance, and leave requests"
        domain="teachers"
        action={
          <Button variant="primary" size="sm" onClick={() => setLeaveModal(true)}>
            Request leave
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Total teachers" value={String(state.teachers.length)} sublabel="TSC registered" />
        <StatCard label="Present today" value={`${present}/${state.teachers.length}`} severity="green" />
        <StatCard label="Pending leave" value={String(pendingLeaves)} severity={pendingLeaves > 0 ? 'amber' : 'green'} />
      </div>

      <SegmentedTabs
        tabs={[
          { id: 'profiles', label: 'Profiles', count: state.teachers.length },
          { id: 'timetable', label: 'Timetable' },
          { id: 'attendance', label: 'Attendance' },
          { id: 'leave', label: 'Leave', count: pendingLeaves },
        ]}
        active={tab}
        onChange={(id) => setTab(id as Tab)}
      />

      {tab === 'profiles' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {state.teachers.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSelectedTeacher(t)}
              className="text-left bg-white border border-slate-200 hover:border-[#1B3A61] rounded-xl p-5 cursor-pointer transition-colors"
            >
              <p className="text-base font-semibold text-[#0C1C33]">{t.name}</p>
              <p className="text-[13px] text-slate-600 mt-0.5">{t.roleTitle}</p>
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

      {tab === 'timetable' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">Day</th>
                  <th className="py-3 px-4 whitespace-nowrap">Time (EAT)</th>
                  <th className="py-3 px-4 whitespace-nowrap">Subject</th>
                  <th className="py-3 px-4 whitespace-nowrap">Class</th>
                  <th className="py-3 px-4 whitespace-nowrap">Teacher</th>
                  <th className="py-3 px-4 whitespace-nowrap">Room</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {state.timetable.map((slot) => {
                  const teacher = state.teachers.find((t) => t.id === slot.teacherId);
                  return (
                    <tr key={slot.id}>
                      <td className="py-3 px-4 font-medium text-[#0C1C33] whitespace-nowrap">{slot.day}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">{slot.period}</td>
                      <td className="py-3 px-4 font-medium whitespace-nowrap">{slot.subject}</td>
                      <td className="py-3 px-4 whitespace-nowrap">Grade {slot.grade} {slot.stream}</td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{teacher?.name ?? '—'}</td>
                      <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap">{slot.room}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'attendance' && (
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
          {state.leaveRequests.map((lv) => (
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
              <p className="text-[12px] text-slate-500">Assigned Classes</p>
              <p className="font-medium mt-0.5">
                {selectedTeacher.assignedClasses.map((c) => `Grade ${c.grade} ${c.stream}`).join(', ')}
              </p>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={leaveModal} onClose={() => setLeaveModal(false)} title="Submit leave request">
        <div className="space-y-4">
          <Field label="Teacher">
            <select value={lvTeacherId} onChange={(e) => setLvTeacherId(e.target.value)} className={inputClass}>
              {state.teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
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
