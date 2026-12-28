import React, { useMemo, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import {
  GradeLevel,
  SmsMessage,
  Student,
  formatDateTimeEAT,
  formatKES,
  useSchool,
} from '../../data/schoolData';
import {
  Button,
  Field,
  Modal,
  PageHeader,
  SearchInput,
  SegmentedTabs,
  StatusLabel,
  inputClass,
} from '../../components/ui';
import { RecordForm, toOptions } from '../../components/ui/RecordForm';
import { BusStopField } from './BusStopField';
import { HomeEditor } from './HomeEditor';

type Tab = 'students' | 'guardians' | 'sms';

export const StudentsDomain: React.FC = () => {
  const { state, role, canAccessClass, sendSms, addRecord, assignStudent } = useSchool();
  const canManage = role === 'Admin' || role === 'Registrar';
  const [tab, setTab] = useState<Tab>('students');
  const [query, setQuery] = useState('');
  const [gradeFilter, setGradeFilter] = useState<'All' | GradeLevel>('All');
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);

  const [smsOpen, setSmsOpen] = useState(false);
  const [smsToName, setSmsToName] = useState('');
  const [smsPhone, setSmsPhone] = useState('');
  const [smsCat, setSmsCat] = useState<SmsMessage['category']>('General');
  const [smsBody, setSmsBody] = useState('');

  const visibleStudents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.students.filter((s) => {
      if (!canAccessClass(s.grade, s.stream)) return false;
      if (gradeFilter !== 'All' && s.grade !== gradeFilter) return false;
      if (!q) return true;
      return s.name.toLowerCase().includes(q) || s.admissionNumber.toLowerCase().includes(q);
    });
  }, [state.students, canAccessClass, gradeFilter, query]);

  // Teachers only see the guardians of their own pupils
  const guardians = state.guardians.filter(
    (g) => role !== 'Teacher' || state.students.some((s) => s.guardianId === g.id && canAccessClass(s.grade, s.stream)),
  );

  const handleSendSms = () => {
    if (!smsToName.trim() || !smsBody.trim()) return;
    sendSms(smsToName.trim(), smsPhone.trim(), smsBody.trim(), smsCat);
    setSmsBody('');
    setSmsOpen(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Students & Parents"
        subtitle="Class lists, guardian directory, and message log"
        domain="students"
        action={
          <>
            {canManage && (
              <RecordForm
                button="Add guardian"
                title="Add parent or guardian"
                fields={[
                  { name: 'name', label: 'Full name' },
                  { name: 'relationship', label: 'Relationship', type: 'select', options: toOptions(['Mother', 'Father', 'Guardian']) },
                  { name: 'phone', label: 'Phone' },
                  { name: 'email', label: 'Email', optional: true },
                  { name: 'location', label: 'Home area', optional: true },
                  { name: 'children', label: 'Children', type: 'multi', optional: true, options: state.students.map((s) => ({ value: s.id, label: s.name })) },
                ]}
                onSave={({ children, relationship, ...v }) =>
                  addRecord('guardians', {
                    name: v.name, phone: v.phone, email: v.email, location: v.location,
                    relationship: relationship as 'Mother' | 'Father' | 'Guardian',
                    studentIds: children ? children.split(',') : [],
                  })
                }
              />
            )}
            {role === 'Admin' && (
              <RecordForm
                button="Post notice"
                title="Post a notice to parents"
                fields={[
                  { name: 'titleEn', label: 'Title' },
                  { name: 'bodyEn', label: 'Message' },
                ]}
                onSave={(v) =>
                  addRecord('notices', {
                    titleEn: v.titleEn, bodyEn: v.bodyEn,
                  })
                }
              />
            )}
            <Button variant="primary" size="sm" onClick={() => setSmsOpen(true)}>
              Log message
            </Button>
          </>
        }
      />

      <SegmentedTabs
        tabs={[
          { id: 'students', label: 'Class Lists', count: visibleStudents.length },
          { id: 'guardians', label: 'Guardians', count: guardians.length },
          { id: 'sms', label: 'Message Log', count: state.smsLogs.length },
        ]}
        active={tab}
        onChange={(id) => setTab(id as Tab)}
      />

      {tab === 'students' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <SearchInput value={query} onChange={setQuery} placeholder="Search student name or admission number..." className="flex-1" />
            <select
              value={gradeFilter}
              onChange={(e) => setGradeFilter(e.target.value === 'All' ? 'All' : (Number(e.target.value) as GradeLevel))}
              className="min-h-[44px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-medium sm:w-40"
            >
              <option value="All">All grades</option>
              {[1, 2, 3, 4, 5, 6].map((g) => <option key={g} value={g}>Grade {g}</option>)}
            </select>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
                    <th className="py-3 px-4 whitespace-nowrap">Admission No.</th>
                    <th className="py-3 px-4 whitespace-nowrap">Student</th>
                    <th className="py-3 px-4 whitespace-nowrap">Class</th>
                    <th className="py-3 px-4 whitespace-nowrap">Guardian</th>
                    <th className="py-3 px-4 whitespace-nowrap text-right">Fee Balance</th>
                    <th className="py-3 px-4 whitespace-nowrap text-right">Profile</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[13px]">
                  {visibleStudents.map((s) => {
                    const g = state.guardians.find((x) => x.id === s.guardianId);
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono tabular-nums text-[#132A4A] whitespace-nowrap">{s.admissionNumber}</td>
                        <td className="py-3 px-4 font-medium text-[#0C1C33] whitespace-nowrap">{s.name}</td>
                        <td className="py-3 px-4 whitespace-nowrap">Grade {s.grade} {s.stream}</td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <p className="text-slate-800">{g?.name ?? '—'}</p>
                          <p className="text-[12px] font-mono text-slate-500">{g?.phone}</p>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-right font-medium whitespace-nowrap">
                          {role === 'Teacher' ? '—' : formatKES(s.feeBalanceKES)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <Button size="sm" variant="secondary" onClick={() => setSelectedStudent(s)}>
                            View
                          </Button>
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

      {tab === 'guardians' && (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {guardians.map((g) => (
            <div key={g.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-[#0C1C33]">{g.name} · {g.relationship}</p>
                <p className="text-[13px] font-mono tabular-nums text-slate-600">{g.phone} · {g.location}</p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setSmsToName(g.name);
                  setSmsPhone(g.phone);
                  setSmsOpen(true);
                }}
              >
                Message
              </Button>
            </div>
          ))}
        </div>
      )}

      {tab === 'sms' && (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {state.smsLogs.map((m) => (
            <div key={m.id} className="p-4 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-[#0C1C33]">
                  {m.recipientName} <span className="font-mono font-normal text-slate-500">({m.phone})</span>
                </p>
                <StatusLabel severity="amber">
                  {m.status}
                </StatusLabel>
              </div>
              <p className="text-[13px] text-slate-700">{m.message}</p>
              <p className="text-[12px] font-mono tabular-nums text-slate-500">
                {m.category} · {m.sentBy} · {formatDateTimeEAT(m.createdAt)}
              </p>
            </div>
          ))}
        </div>
      )}

      <Modal open={Boolean(selectedStudent)} onClose={() => setSelectedStudent(null)} title={selectedStudent?.name ?? ''}>
        {selectedStudent && (() => {
          const current = state.students.find((s) => s.id === selectedStudent.id) ?? selectedStudent;
          const g = state.guardians.find((x) => x.id === current.guardianId);
          const rt = state.routes.find((r) => r.id === current.transportRouteId);
          return (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div><p className="text-[12px] text-slate-500">Admission No.</p><p className="font-mono font-semibold">{selectedStudent.admissionNumber}</p></div>
                <div><p className="text-[12px] text-slate-500">Class</p><p className="font-medium">Grade {selectedStudent.grade} {selectedStudent.stream}</p></div>
                <div><p className="text-[12px] text-slate-500">Class teacher</p><p className="font-medium">{state.streams.find((c) => c.grade === current.grade && c.stream === current.stream)?.classTeacherName || 'Not assigned'}</p></div>
                <div><p className="text-[12px] text-slate-500">Guardian</p><p className="font-medium">{g?.name ?? '—'}</p><p className="font-mono text-[12px] text-slate-500">{g?.phone}</p></div>
                <div><p className="text-[12px] text-slate-500">Transport</p><p className="font-medium">{rt?.name ?? 'Self drop-off'}</p></div>
                {role !== 'Teacher' && (
                  <div><p className="text-[12px] text-slate-500">Fee balance</p><p className="font-mono font-semibold text-[#B45309]">{formatKES(current.feeBalanceKES)}</p></div>
                )}
                <div><p className="text-[12px] text-slate-500">Health note</p><p>{selectedStudent.healthNote}</p></div>
              </div>
              {canManage && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <fieldset>
                    <legend className="text-[13px] font-medium text-slate-700 mb-1.5">Guardians</legend>
                    <div className="max-h-32 overflow-y-auto border border-slate-300 rounded-lg p-2">
                      {state.guardians.length === 0 && <p className="text-[13px] text-slate-500">None added yet.</p>}
                      {state.guardians.map((x) => (
                        <label key={x.id} className="flex items-center gap-2 py-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={current.guardianIds.includes(x.id)}
                            onChange={(e) =>
                              assignStudent(current.id, {
                                guardianIds: e.target.checked
                                  ? [...current.guardianIds, x.id]
                                  : current.guardianIds.filter((id) => id !== x.id),
                              })
                            }
                          />
                          <span className="truncate">{x.name}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <BusStopField student={current} />
                </div>
              )}
              {canManage && current.transportFeeKES > 0 && (
                <div className="p-3 bg-[#F6F7F9] rounded-lg space-y-2">
                  <p>This term's transport charge: {formatKES(current.transportFeeKES)}{!current.transportRouteId && '. It stays although the pupil has left the bus.'}</p>
                  {role === 'Admin' && !current.transportRouteId && (
                    <Button size="sm" variant="secondary" onClick={() => assignStudent(current.id, { removeTransportCharge: true })}>Remove charge</Button>
                  )}
                </div>
              )}
              {canManage && <HomeEditor key={current.id} student={current} />}
              {g && (
                <Button
                  variant="primary"
                  onClick={() => {
                    setSmsToName(g.name);
                    setSmsPhone(g.phone);
                    setSelectedStudent(null);
                    setSmsOpen(true);
                  }}
                >
                  Log message to guardian
                </Button>
              )}
            </div>
          );
        })()}
      </Modal>

      <Modal open={smsOpen} onClose={() => setSmsOpen(false)} title="Log a message">
        <div className="space-y-4">
          <p className="text-[13px] font-medium text-[#B45309]">No SMS provider is connected. This keeps a record but does not send anything to the phone.</p>
          <Field label="Recipient name"><input value={smsToName} onChange={(e) => setSmsToName(e.target.value)} className={inputClass} /></Field>
          <Field label="Phone number"><input value={smsPhone} onChange={(e) => setSmsPhone(e.target.value)} className={inputClass} /></Field>
          <Field label="Category">
            <select value={smsCat} onChange={(e) => setSmsCat(e.target.value as SmsMessage['category'])} className={inputClass}>
              {['General', 'Fees', 'Attendance', 'Transport', 'Exams'].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Message">
            <textarea rows={3} value={smsBody} onChange={(e) => setSmsBody(e.target.value)} placeholder="Type SMS text..." className={inputClass} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setSmsOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleSendSms}>
              Save message
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
