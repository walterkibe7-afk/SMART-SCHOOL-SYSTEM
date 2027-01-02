import React, { useState } from 'react';
import {
  BloodGroup,
  ClubRole,
  CompetitionLevel,
  DisciplineIncidentType,
  Student,
  StudentHealthRecord,
  formatDateDDMMYYYY,
  formatKES,
  getTodayISO,
  useSchool,
} from '../../data/schoolData';
import { Button, Field, Modal, SegmentedTabs, StatusLabel, inputClass } from '../../components/ui';
import { BusStopField } from './BusStopField';
import { HomeEditor } from './HomeEditor';

type ProfileTab = 'overview' | 'health' | 'discipline' | 'cocurricular' | 'boarding';

const EMPTY_HEALTH: StudentHealthRecord = {
  bloodGroup: '',
  allergies: '',
  chronicConditions: '',
  medicalNotes: '',
  lastCheckupDate: '',
  nhifNumber: '',
};

export const StudentProfileModal: React.FC<{
  student: Student | null;
  onClose: () => void;
  onMessageGuardian: (name: string, phone: string) => void;
}> = ({ student, onClose, onMessageGuardian }) => {
  const {
    state,
    role,
    activeTeacherId,
    assignStudent,
    saveStudentHealth,
    addDisciplineRecord,
    updateDisciplineRecord,
    addLeadershipRole,
    endLeadershipRole,
    addClubMember,
    removeClubMember,
    addCompetition,
    assignBoarding,
    removeBoarding,
  } = useSchool();

  const [tab, setTab] = useState<ProfileTab>('overview');
  const [feedback, setFeedback] = useState('');

  // Health draft
  const current = student ? state.students.find((s) => s.id === student.id) ?? student : null;
  const [healthDraft, setHealthDraft] = useState<StudentHealthRecord>(EMPTY_HEALTH);
  const [healthInitId, setHealthInitId] = useState('');

  // Discipline form
  const [incType, setIncType] = useState<DisciplineIncidentType>('Behavioral');
  const [incDesc, setIncDesc] = useState('');
  const [incAction, setIncAction] = useState('');
  const [incDays, setIncDays] = useState(0);
  const [incDate, setIncDate] = useState(getTodayISO());
  const [incParentVis, setIncParentVis] = useState(false);

  // Leadership form
  const [leadTitle, setLeadTitle] = useState('Class Prefect');
  const [leadScope, setLeadScope] = useState('School');
  const [leadDate, setLeadDate] = useState(getTodayISO());

  // Club join form
  const [joinClubId, setJoinClubId] = useState('');
  const [joinRole, setJoinRole] = useState<ClubRole>('member');

  // Competition form
  const [compName, setCompName] = useState('');
  const [compCategory, setCompCategory] = useState('Science & Innovation');
  const [compLevel, setCompLevel] = useState<CompetitionLevel>('school');
  const [compAward, setCompAward] = useState('Participant');
  const [compDate, setCompDate] = useState(getTodayISO());

  // Boarding form
  const [dormId, setDormId] = useState('');
  const [bedNumber, setBedNumber] = useState('');
  const [boardingStatus, setBoardingStatus] = useState<'Active' | 'Checked out' | 'Suspended'>('Active');

  if (!current) return null;

  if (healthInitId !== current.id) {
    setHealthInitId(current.id);
    setHealthDraft(current.healthRecord ?? EMPTY_HEALTH);
    setDormId(current.boarding?.dormitoryId ?? state.dormitories[0]?.id ?? '');
    setBedNumber(current.boarding?.bedNumber ?? '');
    setBoardingStatus(current.boarding?.status ?? 'Active');
    setJoinClubId(state.clubs[0]?.id ?? '');
    setTab('overview');
    setFeedback('');
  }

  const canManage = role === 'Admin' || role === 'Registrar';
  const isClassTeacher =
    role === 'Teacher' &&
    state.streams.some(
      (s) => s.grade === current.grade && s.stream === current.stream && s.classTeacherId === activeTeacherId,
    );
  const canEditRecords = canManage || isClassTeacher;
  const canEditCoCurricular = canEditRecords || role === 'Teacher' || role === 'Sports master';

  const g = state.guardians.find((x) => x.id === current.guardianId);
  const rt = state.routes.find((r) => r.id === current.transportRouteId);
  const disciplineList = state.disciplineRecords.filter((d) => d.studentId === current.id);
  const leadershipList = state.leadershipRoles.filter((l) => l.studentId === current.id);
  const clubList = state.clubMemberships.filter((m) => m.studentId === current.id);
  const compList = state.competitions.filter((c) => c.studentId === current.id);

  const runAction = async (fn: () => Promise<{ ok: boolean; error?: string }>, okMsg: string) => {
    setFeedback('');
    const res = await fn();
    setFeedback(res.ok ? okMsg : res.error ?? 'Could not save.');
  };

  return (
    <Modal open={Boolean(student)} onClose={onClose} title={current.name}>
      <div className="space-y-4 text-sm">
        <SegmentedTabs
          tabs={[
            { id: 'overview', label: 'Overview' },
            { id: 'health', label: 'Health' },
            { id: 'discipline', label: 'Discipline', count: disciplineList.length },
            { id: 'cocurricular', label: 'Leadership & Clubs', count: leadershipList.length + clubList.length + compList.length },
            { id: 'boarding', label: 'Boarding' },
          ]}
          active={tab}
          onChange={(id) => {
            setFeedback('');
            setTab(id as ProfileTab);
          }}
        />

        {feedback && (
          <p className="text-[13px] font-medium px-3 py-2 rounded-lg bg-[#F0F4F8] text-[#132A4A]">
            {feedback}
          </p>
        )}

        {tab === 'overview' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div><p className="text-[12px] text-slate-500">Admission No.</p><p className="font-mono font-semibold">{current.admissionNumber}</p></div>
              <div><p className="text-[12px] text-slate-500">Class</p><p className="font-medium">Grade {current.grade} {current.stream}</p></div>
              <div><p className="text-[12px] text-slate-500">Class teacher</p><p className="font-medium">{state.streams.find((c) => c.grade === current.grade && c.stream === current.stream)?.classTeacherName || 'Not assigned'}</p></div>
              <div><p className="text-[12px] text-slate-500">Guardian</p><p className="font-medium">{g?.name ?? '—'}</p><p className="font-mono text-[12px] text-slate-500">{g?.phone}</p></div>
              <div><p className="text-[12px] text-slate-500">Transport</p><p className="font-medium">{rt?.name ?? 'Self drop-off'}</p></div>
              {role !== 'Teacher' && (
                <div><p className="text-[12px] text-slate-500">Fee balance</p><p className="font-mono font-semibold text-[#B45309]">{formatKES(current.feeBalanceKES)}</p></div>
              )}
              <div><p className="text-[12px] text-slate-500">Health note</p><p>{current.healthNote}</p></div>
              <div><p className="text-[12px] text-slate-500">Boarding</p><p>{current.boarding ? `${current.boarding.dormitoryName} · Bed ${current.boarding.bedNumber}` : current.boardingStatus}</p></div>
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
              <Button variant="primary" onClick={() => onMessageGuardian(g.name, g.phone)}>
                Log message to guardian
              </Button>
            )}
          </div>
        )}

        {tab === 'health' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Blood group">
                <select
                  disabled={!canEditRecords}
                  value={healthDraft.bloodGroup}
                  onChange={(e) => setHealthDraft({ ...healthDraft, bloodGroup: e.target.value as BloodGroup })}
                  className={inputClass}
                >
                  {['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                    <option key={bg} value={bg}>{bg || 'Unknown'}</option>
                  ))}
                </select>
              </Field>
              <Field label="NHIF / SHA / SHIF No.">
                <input
                  disabled={!canEditRecords}
                  value={healthDraft.nhifNumber}
                  onChange={(e) => setHealthDraft({ ...healthDraft, nhifNumber: e.target.value })}
                  placeholder="Optional"
                  className={inputClass}
                />
              </Field>
              <Field label="Last checkup date">
                <input
                  disabled={!canEditRecords}
                  type="date"
                  value={healthDraft.lastCheckupDate}
                  onChange={(e) => setHealthDraft({ ...healthDraft, lastCheckupDate: e.target.value })}
                  className={inputClass}
                />
              </Field>
            </div>
            <Field label="Allergies">
              <input
                disabled={!canEditRecords}
                value={healthDraft.allergies}
                onChange={(e) => setHealthDraft({ ...healthDraft, allergies: e.target.value })}
                placeholder="e.g. Peanuts, Penicillin"
                className={inputClass}
              />
            </Field>
            <Field label="Chronic conditions">
              <input
                disabled={!canEditRecords}
                value={healthDraft.chronicConditions}
                onChange={(e) => setHealthDraft({ ...healthDraft, chronicConditions: e.target.value })}
                placeholder="e.g. Asthma, Diabetes"
                className={inputClass}
              />
            </Field>
            <Field label="Medical notes (shown to exam supervisors)">
              <textarea
                disabled={!canEditRecords}
                rows={2}
                value={healthDraft.medicalNotes}
                onChange={(e) => setHealthDraft({ ...healthDraft, medicalNotes: e.target.value })}
                placeholder="Emergency instructions or medication notes..."
                className={inputClass}
              />
            </Field>
            {canEditRecords && (
              <div className="flex justify-end">
                <Button variant="primary" onClick={() => runAction(() => saveStudentHealth(current.id, healthDraft), 'Health record saved.')}>
                  Save health record
                </Button>
              </div>
            )}
          </div>
        )}

        {tab === 'discipline' && (
          <div className="space-y-4">
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {disciplineList.length === 0 ? (
                <p className="p-3 text-slate-500">No discipline incidents recorded.</p>
              ) : (
                disciplineList.map((d) => (
                  <div key={d.id} className="p-3 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#0C1C33]">
                        {d.incidentType} · {formatDateDDMMYYYY(d.incidentDate)}
                      </span>
                      <div className="flex items-center gap-2">
                        {d.suspensionDays > 0 && <StatusLabel severity="red">{d.suspensionDays}d suspension</StatusLabel>}
                        <StatusLabel severity={d.resolved ? 'green' : 'amber'}>{d.resolved ? 'Resolved' : 'Open'}</StatusLabel>
                      </div>
                    </div>
                    <p className="text-slate-700">{d.description}</p>
                    {d.actionTaken && <p className="text-[12px] text-slate-600">Action: {d.actionTaken}</p>}
                    <p className="text-[12px] text-slate-500">Reported by {d.reportedBy}</p>
                    {canEditRecords && (
                      <div className="flex flex-wrap gap-3 pt-1 text-[12px]">
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={d.parentVisible}
                            onChange={(e) => updateDisciplineRecord(d.id, { parentVisible: e.target.checked })}
                          />
                          <span>Visible to parent</span>
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={d.resolved}
                            onChange={(e) => updateDisciplineRecord(d.id, { resolved: e.target.checked })}
                          />
                          <span>Resolved</span>
                        </label>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {canEditRecords && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                <p className="font-semibold text-[#0C1C33]">Log new incident</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <Field label="Type">
                    <select value={incType} onChange={(e) => setIncType(e.target.value as DisciplineIncidentType)} className={inputClass}>
                      {['Behavioral', 'Academic', 'Attendance', 'Uniform', 'Bullying', 'Property Damage', 'Other'].map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Date">
                    <input type="date" value={incDate} onChange={(e) => setIncDate(e.target.value)} className={inputClass} />
                  </Field>
                  <Field label="Suspension days">
                    <input type="number" min={0} max={90} value={incDays} onChange={(e) => setIncDays(Number(e.target.value) || 0)} className={inputClass} />
                  </Field>
                </div>
                <Field label="Description">
                  <textarea rows={2} value={incDesc} onChange={(e) => setIncDesc(e.target.value)} className={inputClass} />
                </Field>
                <Field label="Action taken">
                  <input value={incAction} onChange={(e) => setIncAction(e.target.value)} placeholder="e.g. Counselling, warning, parent meeting" className={inputClass} />
                </Field>
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-[13px] cursor-pointer">
                    <input type="checkbox" checked={incParentVis} onChange={(e) => setIncParentVis(e.target.checked)} />
                    <span>Show to parent</span>
                  </label>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      if (!incDesc.trim()) return;
                      runAction(
                        () =>
                          addDisciplineRecord(current.id, {
                            incidentType: incType,
                            description: incDesc.trim(),
                            reportedBy: '',
                            actionTaken: incAction.trim(),
                            suspensionDays: incDays,
                            incidentDate: incDate,
                            parentVisible: incParentVis,
                            resolved: false,
                          }),
                        'Incident logged.',
                      );
                      setIncDesc('');
                      setIncAction('');
                      setIncDays(0);
                    }}
                  >
                    Log incident
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'cocurricular' && (
          <div className="space-y-4">
            {/* Leadership */}
            <div className="space-y-2">
              <p className="font-semibold text-[#0C1C33]">Leadership &amp; Prefect Roles</p>
              {leadershipList.length === 0 ? (
                <p className="text-slate-500">No leadership roles recorded.</p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {leadershipList.map((l) => (
                    <div key={l.id} className="p-2.5 flex items-center justify-between gap-2">
                      <div>
                        <p className="font-medium text-[#0C1C33]">{l.roleTitle} · {l.scope}</p>
                        <p className="text-[12px] text-slate-500">
                          From {formatDateDDMMYYYY(l.dateAssigned)}{l.dateEnded ? ` to ${formatDateDDMMYYYY(l.dateEnded)}` : ' (Active)'}
                        </p>
                      </div>
                      {canEditRecords && !l.dateEnded && (
                        <Button size="sm" variant="secondary" onClick={() => endLeadershipRole(l.id, getTodayISO())}>
                          End role
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {canEditRecords && (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1">
                  <input value={leadTitle} onChange={(e) => setLeadTitle(e.target.value)} placeholder="Role (e.g. Head Boy)" className={inputClass} />
                  <input value={leadScope} onChange={(e) => setLeadScope(e.target.value)} placeholder="Scope (School / Class)" className={inputClass} />
                  <input type="date" value={leadDate} onChange={(e) => setLeadDate(e.target.value)} className={inputClass} />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      leadTitle.trim() &&
                      runAction(
                        () => addLeadershipRole(current.id, { roleTitle: leadTitle.trim(), scope: leadScope.trim() || 'School', dateAssigned: leadDate, dateEnded: '', notes: '' }),
                        'Leadership role added.',
                      )
                    }
                  >
                    Assign role
                  </Button>
                </div>
              )}
            </div>

            {/* Clubs */}
            <div className="space-y-2 pt-2 border-t border-slate-200">
              <p className="font-semibold text-[#0C1C33]">Clubs &amp; Societies</p>
              {clubList.length === 0 ? (
                <p className="text-slate-500">Not in any club yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {clubList.map((m) => (
                    <div key={m.id} className="p-2.5 flex items-center justify-between gap-2">
                      <div>
                        <p className="font-medium text-[#0C1C33]">{m.clubName} <span className="text-slate-500">({m.clubCategory})</span></p>
                        <p className="text-[12px] text-slate-500 capitalize">Role: {m.role}</p>
                      </div>
                      {canEditCoCurricular && (
                        <Button size="sm" variant="secondary" onClick={() => removeClubMember(m.clubId, current.id)}>
                          Remove
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {canEditCoCurricular && state.clubs.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                  <select value={joinClubId} onChange={(e) => setJoinClubId(e.target.value)} className={inputClass}>
                    {state.clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <select value={joinRole} onChange={(e) => setJoinRole(e.target.value as ClubRole)} className={inputClass}>
                    {['member', 'secretary', 'chairperson', 'treasurer'].map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      joinClubId &&
                      runAction(() => addClubMember(joinClubId, { studentId: current.id, role: joinRole, dateJoined: getTodayISO() }), 'Club updated.')
                    }
                  >
                    Add to club
                  </Button>
                </div>
              )}
            </div>

            {/* Competitions */}
            <div className="space-y-2 pt-2 border-t border-slate-200">
              <p className="font-semibold text-[#0C1C33]">Competitions &amp; Awards</p>
              {compList.length === 0 ? (
                <p className="text-slate-500">No competitions recorded.</p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {compList.map((c) => (
                    <div key={c.id} className="p-2.5 flex items-center justify-between gap-2">
                      <div>
                        <p className="font-medium text-[#0C1C33]">{c.eventName}</p>
                        <p className="text-[12px] text-slate-500">{c.category} · {c.level} · {formatDateDDMMYYYY(c.eventDate)}</p>
                      </div>
                      <StatusLabel severity="green">{c.award}</StatusLabel>
                    </div>
                  ))}
                </div>
              )}
              {canEditCoCurricular && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <input value={compName} onChange={(e) => setCompName(e.target.value)} placeholder="Event (e.g. Science Congress)" className={inputClass} />
                  <input value={compCategory} onChange={(e) => setCompCategory(e.target.value)} placeholder="Category" className={inputClass} />
                  <select value={compLevel} onChange={(e) => setCompLevel(e.target.value as CompetitionLevel)} className={inputClass}>
                    {['school', 'zonal', 'county', 'regional', 'national'].map((lv) => <option key={lv} value={lv}>{lv}</option>)}
                  </select>
                  <input value={compAward} onChange={(e) => setCompAward(e.target.value)} placeholder="Award / Position" className={inputClass} />
                  <input type="date" value={compDate} onChange={(e) => setCompDate(e.target.value)} className={inputClass} />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      if (!compName.trim()) return;
                      runAction(
                        () =>
                          addCompetition(current.id, {
                            eventName: compName.trim(),
                            category: compCategory.trim() || 'Co-curricular',
                            level: compLevel,
                            award: compAward.trim() || 'Participant',
                            eventDate: compDate,
                            notes: '',
                          }),
                        'Award recorded.',
                      );
                      setCompName('');
                    }}
                  >
                    Record award
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'boarding' && (
          <div className="space-y-4">
            {current.boarding ? (
              <div className="p-3 bg-[#F0F4F8] rounded-lg flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-[#0C1C33]">{current.boarding.dormitoryName} · Bed {current.boarding.bedNumber}</p>
                  <p className="text-[12px] text-slate-600">Status: {current.boarding.status} · Assigned {formatDateDDMMYYYY(current.boarding.assignedAt)}</p>
                </div>
                {canManage && (
                  <Button size="sm" variant="secondary" onClick={() => runAction(() => removeBoarding(current.id), 'Boarding removed.')}>
                    Check out
                  </Button>
                )}
              </div>
            ) : (
              <p className="text-slate-600">Currently a {current.boardingStatus} pupil (no dormitory bed assigned).</p>
            )}
            {canManage && (
              state.dormitories.length === 0 ? (
                <p className="text-[13px] text-slate-500">Add a dormitory on the Boarding tab of Students &amp; Parents first.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select value={dormId} onChange={(e) => setDormId(e.target.value)} className={inputClass}>
                    {state.dormitories.map((d) => (
                      <option key={d.id} value={d.id}>{d.name} ({d.occupied}/{d.capacity})</option>
                    ))}
                  </select>
                  <input value={bedNumber} onChange={(e) => setBedNumber(e.target.value)} placeholder="Bed number (e.g. B-12)" className={inputClass} />
                  <select value={boardingStatus} onChange={(e) => setBoardingStatus(e.target.value as 'Active' | 'Checked out' | 'Suspended')} className={inputClass}>
                    <option value="Active">Active</option>
                    <option value="Checked out">Checked out</option>
                    <option value="Suspended">Suspended</option>
                  </select>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() =>
                      dormId &&
                      bedNumber.trim() &&
                      runAction(
                        () => assignBoarding(current.id, { dormitoryId: dormId, bedNumber: bedNumber.trim(), status: boardingStatus }),
                        'Boarding updated.',
                      )
                    }
                  >
                    Save boarding
                  </Button>
                </div>
              )
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
