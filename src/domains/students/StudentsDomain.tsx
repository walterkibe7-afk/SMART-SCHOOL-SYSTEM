import React, { useMemo, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import {
  ClubCategory,
  GradeLevel,
  SmsMessage,
  StreamName,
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
import { StudentProfileModal } from './StudentProfileModal';
import { SpecialNeedsTab } from './SpecialNeedsTab';
import { BulkImportTab } from './BulkImportTab';

type Tab = 'students' | 'special-needs' | 'bulk-import' | 'cocurricular' | 'boarding' | 'guardians' | 'sms';

export const StudentsDomain: React.FC = () => {
  const { state, role, canAccessClass, sendSms, addRecord, addClub, addDormitory, promoteStudents } = useSchool();
  const canManage = role === 'Admin' || role === 'Registrar';
  const canManageClubs = canManage || role === 'Teacher' || role === 'Sports master';
  const [tab, setTab] = useState<Tab>('students');
  const [query, setQuery] = useState('');
  const [gradeFilter, setGradeFilter] = useState<'All' | GradeLevel>('All');
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);

  // Bulk Class Promotion modal
  const [promoOpen, setPromoOpen] = useState(false);
  const [fromGrade, setFromGrade] = useState<GradeLevel>(1);
  const [fromStream, setFromStream] = useState<'All' | StreamName>('All');
  const [toGrade, setToGrade] = useState<GradeLevel>(2);
  const [toStream, setToStream] = useState<'Same' | StreamName>('Same');
  const [updateTermFee, setUpdateTermFee] = useState(false);
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoMsg, setPromoMsg] = useState('');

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
            {canManage && (
              <Button variant="secondary" size="sm" onClick={() => { setPromoMsg(''); setPromoOpen(true); }}>
                Promote / Rollover
              </Button>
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
          { id: 'special-needs', label: 'Special Needs & IEPs', count: state.specialNeeds.length },
          ...(canManage ? [{ id: 'bulk-import', label: 'Bulk Import' }] : []),
          { id: 'cocurricular', label: 'Clubs & Leadership', count: state.clubs.length + state.leadershipRoles.length },
          { id: 'boarding', label: 'Boarding', count: state.dormitories.length },
          { id: 'guardians', label: 'Guardians', count: guardians.length },
          { id: 'sms', label: 'Message Log', count: state.smsLogs.length },
        ]}
        active={tab}
        onChange={(id) => setTab(id as Tab)}
      />

      {tab === 'special-needs' && <SpecialNeedsTab />}

      {tab === 'bulk-import' && canManage && <BulkImportTab />}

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

      {tab === 'cocurricular' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#0C1C33]">Clubs &amp; Societies</h2>
              {canManageClubs && (
                <RecordForm
                  button="Add club"
                  title="Create club or society"
                  fields={[
                    { name: 'name', label: 'Club name' },
                    {
                      name: 'category',
                      label: 'Category',
                      type: 'select',
                      options: toOptions([
                        'Academic',
                        'Religious',
                        'Community',
                        'Arts & Culture',
                        'Sports & Games',
                        'STEM & Innovation',
                        'Environment',
                      ]),
                    },
                    { name: 'meetingDay', label: 'Meeting day', optional: true },
                    { name: 'description', label: 'Description', optional: true },
                  ]}
                  onSave={(v) =>
                    addClub({
                      name: v.name,
                      category: v.category as ClubCategory,
                      patronTeacherId: '',
                      meetingDay: v.meetingDay,
                      description: v.description,
                    }).then((r) => (r.ok ? undefined : r.error))
                  }
                />
              )}
            </div>
            {state.clubs.length === 0 ? (
              <p className="text-sm text-slate-500">No clubs created yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {state.clubs.map((c) => {
                  const members = state.clubMemberships.filter((m) => m.clubId === c.id && !m.dateLeft);
                  return (
                    <div key={c.id} className="p-3 border border-slate-200 rounded-lg space-y-1">
                      <p className="font-semibold text-[#0C1C33]">{c.name}</p>
                      <p className="text-[12px] text-slate-500">{c.category}{c.meetingDay ? ` · ${c.meetingDay}` : ''}</p>
                      <p className="text-[12px] text-slate-600">{members.length} active member{members.length === 1 ? '' : 's'}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <h2 className="text-base font-semibold text-[#0C1C33]">Student Leadership (Prefects &amp; Captains)</h2>
            {state.leadershipRoles.length === 0 ? (
              <p className="text-sm text-slate-500">No leadership roles assigned yet. Open a student profile to assign one.</p>
            ) : (
              <div className="divide-y divide-slate-100 text-sm">
                {state.leadershipRoles.map((l) => {
                  const stu = state.students.find((s) => s.id === l.studentId);
                  return (
                    <div key={l.id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <p className="font-medium text-[#0C1C33]">{stu?.name ?? 'Student'} · {l.roleTitle}</p>
                        <p className="text-[12px] text-slate-500">{l.scope} · From {l.dateAssigned}{l.dateEnded ? ` to ${l.dateEnded}` : ' (Active)'}</p>
                      </div>
                      <StatusLabel severity={l.dateEnded ? 'amber' : 'green'}>{l.dateEnded ? 'Ended' : 'Active'}</StatusLabel>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'boarding' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#0C1C33]">Dormitories &amp; Boarding</h2>
              <p className="text-[13px] text-slate-500">Configure dormitories and assign student beds from their profile.</p>
            </div>
            {canManage && (
              <RecordForm
                button="Add dormitory"
                title="Add dormitory"
                fields={[
                  { name: 'name', label: 'Dormitory name' },
                  { name: 'gender', label: 'Gender', type: 'select', options: toOptions(['M', 'F', 'Mixed']) },
                  { name: 'capacity', label: 'Bed capacity', type: 'number' },
                  { name: 'houseMaster', label: 'House master / patron', optional: true },
                ]}
                onSave={(v) =>
                  addDormitory({
                    name: v.name,
                    gender: v.gender as 'M' | 'F' | 'Mixed',
                    capacity: Number(v.capacity) || 20,
                    houseMaster: v.houseMaster,
                  }).then((r) => (r.ok ? undefined : r.error))
                }
              />
            )}
          </div>
          {state.dormitories.length === 0 ? (
            <p className="text-sm text-slate-500">No dormitories configured yet (school is currently day / lunch program).</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {state.dormitories.map((d) => (
                <div key={d.id} className="p-3 border border-slate-200 rounded-lg space-y-1">
                  <p className="font-semibold text-[#0C1C33]">{d.name} ({d.gender})</p>
                  <p className="text-[13px] font-mono tabular-nums text-slate-700">{d.occupied} / {d.capacity} beds occupied</p>
                  {d.houseMaster && <p className="text-[12px] text-slate-500">House master: {d.houseMaster}</p>}
                </div>
              ))}
            </div>
          )}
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

      <StudentProfileModal
        student={selectedStudent}
        onClose={() => setSelectedStudent(null)}
        onMessageGuardian={(name, phone) => {
          setSmsToName(name);
          setSmsPhone(phone);
          setSelectedStudent(null);
          setSmsOpen(true);
        }}
      />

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

      {/* Bulk Class Promotion Modal */}
      <Modal open={promoOpen} onClose={() => setPromoOpen(false)} title="Bulk Class Promotion Rollover">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setPromoBusy(true);
            setPromoMsg('');
            const isGrad = fromGrade === 6;
            const res = await promoteStudents({
              fromGrade,
              fromStream: fromStream === 'All' ? undefined : fromStream,
              toGrade: isGrad ? undefined : toGrade,
              toStream: isGrad || toStream === 'Same' ? undefined : toStream,
              graduate: isGrad,
              updateTermFee: !isGrad && updateTermFee,
            });
            setPromoBusy(false);
            if (res.ok) {
              setPromoOpen(false);
            } else {
              setPromoMsg(res.error ?? 'Promotion failed.');
            }
          }}
        >
          <p className="text-[13px] text-slate-600">
            Move an entire class to the next grade at year-end (or mark Grade 6 as <strong>Graduated / Alumni</strong>). Historical fee ledgers, receipts, and balances are preserved.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="From Grade">
              <select
                value={fromGrade}
                onChange={(e) => {
                  const g = Number(e.target.value) as GradeLevel;
                  setFromGrade(g);
                  if (g < 6) setToGrade((g + 1) as GradeLevel);
                }}
                className={inputClass}
              >
                {([1, 2, 3, 4, 5, 6] as GradeLevel[]).map((g) => (
                  <option key={g} value={g}>Grade {g}</option>
                ))}
              </select>
            </Field>
            <Field label="From Stream">
              <select value={fromStream} onChange={(e) => setFromStream(e.target.value as 'All' | StreamName)} className={inputClass}>
                <option value="All">All streams</option>
                <option value="Blue">Blue</option>
                <option value="Yellow">Yellow</option>
              </select>
            </Field>
          </div>
          {fromGrade === 6 ? (
            <div className="p-3 rounded-lg bg-[#F0F4F8] border border-[#BCCCDC] text-[13px] text-[#132A4A]">
              Active Grade 6 pupils{fromStream !== 'All' ? ` (${fromStream})` : ''} will be marked as <strong>Graduated</strong> (Alumni) while keeping their historical fee ledgers intact.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Promote To Grade">
                  <select value={toGrade} onChange={(e) => setToGrade(Number(e.target.value) as GradeLevel)} className={inputClass}>
                    {([2, 3, 4, 5, 6] as GradeLevel[]).map((g) => (
                      <option key={g} value={g}>Grade {g}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Target Stream">
                  <select value={toStream} onChange={(e) => setToStream(e.target.value as 'Same' | StreamName)} className={inputClass}>
                    <option value="Same">Keep current stream</option>
                    <option value="Blue">Blue</option>
                    <option value="Yellow">Yellow</option>
                  </select>
                </Field>
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input type="checkbox" checked={updateTermFee} onChange={(e) => setUpdateTermFee(e.target.checked)} />
                <span>Update current term fee to Grade {toGrade} structure now</span>
              </label>
            </>
          )}
          <p className="text-xs font-medium text-slate-500">
            Matching active pupils:{' '}
            <strong>
              {state.students.filter((s) => s.status === 'Active' && s.grade === fromGrade && (fromStream === 'All' || s.stream === fromStream)).length}
            </strong>
          </p>
          {promoMsg && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{promoMsg}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setPromoOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={promoBusy}>
              {fromGrade === 6 ? 'Graduate Class' : 'Promote Class'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
