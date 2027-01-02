import React, { useMemo, useState } from 'react';
import {
  GradeLevel,
  useSchool,
} from '../../data/schoolData';
import {
  Button,
  Field,
  Modal,
  StatusLabel,
  inputClass,
} from '../../components/ui';

export const ExamSeatingTab: React.FC = () => {
  const {
    state,
    role,
    addExamRoom,
    removeExamRoom,
    generateExamSeating,
    clearExamSeating,
  } = useSchool();
  const canManage = role === 'Admin' || role === 'Exams officer';

  const examNames = useMemo(() => {
    const names = new Set<string>();
    state.examEvents.forEach((e) => names.add(e.name));
    state.examSeatingPlans.forEach((s) => names.add(s.examName));
    if (names.size === 0) names.add('End of term');
    return [...names];
  }, [state.examEvents, state.examSeatingPlans]);

  const [selectedExam, setSelectedExam] = useState(examNames[0] ?? 'End of term');
  const [grades, setGrades] = useState<GradeLevel[]>([1, 2, 3, 4, 5, 6]);
  const [selectedRoomIds, setSelectedRoomIds] = useState<string[]>([]);
  const [roomModal, setRoomModal] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [rowsCount, setRowsCount] = useState(5);
  const [colsCount, setColsCount] = useState(6);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const specialNeedsMap = useMemo(
    () => new Map(state.specialNeeds.filter((sn) => sn.status === 'Active').map((sn) => [sn.studentId, sn])),
    [state.specialNeeds],
  );

  const planForExam = useMemo(
    () => state.examSeatingPlans.filter((s) => s.examName === selectedExam),
    [state.examSeatingPlans, selectedExam],
  );

  const groupedByRoom = useMemo(() => {
    const map = new Map<string, typeof planForExam>();
    for (const item of planForExam) {
      const list = map.get(item.roomName) ?? [];
      list.push(item);
      map.set(item.roomName, list);
    }
    return [...map.entries()];
  }, [planForExam]);

  const toggleGrade = (g: GradeLevel) => {
    setGrades((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g].sort()));
  };

  const handleGenerate = async () => {
    if (!selectedExam.trim() || grades.length === 0) return;
    setBusy(true);
    setMsg('');
    const res = await generateExamSeating({
      examName: selectedExam.trim(),
      grades,
      roomIds: selectedRoomIds.length > 0 ? selectedRoomIds : undefined,
    });
    setBusy(false);
    if (!res.ok) setMsg(res.error ?? 'Could not generate seating plan.');
  };

  const handleAddRoom = async () => {
    if (!roomName.trim()) return;
    setBusy(true);
    setMsg('');
    const res = await addExamRoom({
      name: roomName.trim(),
      rowsCount,
      colsCount,
      capacity: rowsCount * colsCount,
    });
    setBusy(false);
    if (!res.ok) {
      setMsg(res.error ?? 'Could not add room.');
      return;
    }
    setRoomName('');
    setRoomModal(false);
  };

  return (
    <div className="space-y-5">
      {/* Planner controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Exam Seating Planner (Stream-Separated)
            </h3>
            <p className="text-xs text-slate-500">
              Assigns candidates to rooms and desks without mixing streams in any room. Special needs accommodations are flagged on each desk.
            </p>
          </div>
          {canManage && (
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => setRoomModal(true)}>
                + Add Room
              </Button>
              {planForExam.length > 0 && (
                <Button size="sm" variant="secondary" onClick={() => void clearExamSeating(selectedExam)}>
                  Clear Plan
                </Button>
              )}
              <Button size="sm" disabled={busy} onClick={() => void handleGenerate()}>
                {busy ? 'Generating…' : 'Generate Seating Plan'}
              </Button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Field label="Exam Name">
            <select
              className={inputClass}
              value={selectedExam}
              onChange={(e) => setSelectedExam(e.target.value)}
            >
              {examNames.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </Field>

          <Field label="Grades to Seat">
            <div className="flex flex-wrap gap-1.5 pt-1">
              {([1, 2, 3, 4, 5, 6] as GradeLevel[]).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => toggleGrade(g)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium border ${
                    grades.includes(g)
                      ? 'bg-[#132A4A] text-white border-[#132A4A]'
                      : 'bg-white text-slate-600 border-slate-200'
                  }`}
                >
                  G{g}
                </button>
              ))}
            </div>
          </Field>

          <Field label="Available Rooms (leave unselected for all)">
            <div className="flex flex-wrap gap-1.5 pt-1">
              {state.examRooms.map((r) => {
                const picked = selectedRoomIds.includes(r.id);
                return (
                  <div key={r.id} className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedRoomIds((prev) =>
                          prev.includes(r.id) ? prev.filter((id) => id !== r.id) : [...prev, r.id],
                        )
                      }
                      className={`px-2.5 py-1 rounded-md text-xs border ${
                        picked
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {r.name} ({r.capacity})
                    </button>
                    {canManage && (
                      <button
                        type="button"
                        title="Remove room"
                        onClick={() => void removeExamRoom(r.id)}
                        className="text-xs text-slate-400 hover:text-red-600 px-1"
                      >
                        ×
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </Field>
        </div>

        {msg && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{msg}</div>
        )}
      </div>

      {/* Room grids */}
      {groupedByRoom.length > 0 ? (
        <div className="space-y-4">
          {groupedByRoom.map(([rName, seats]) => {
            const cohortLabel = seats[0] ? `Grade ${seats[0].grade} ${seats[0].stream}` : '';
            return (
              <div key={rName} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900">{rName}</h4>
                    <p className="text-xs text-slate-500">
                      Dedicated to <span className="font-medium text-slate-700">{cohortLabel}</span> · {seats.length} candidate(s)
                    </p>
                  </div>
                  <StatusLabel severity="green">Stream-pure</StatusLabel>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-2">
                  {seats.map((seat) => {
                    const sn = specialNeedsMap.get(seat.studentId);
                    return (
                      <div
                        key={seat.id}
                        className={`rounded-lg border p-2.5 text-xs ${
                          sn ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between font-mono font-semibold text-slate-700">
                          <span>Desk {seat.seatLabel}</span>
                          <span className="text-[10px] text-slate-400">#{seat.seatNumber}</span>
                        </div>
                        <p className="font-medium text-slate-900 truncate mt-1">{seat.studentName}</p>
                        <p className="text-[11px] text-slate-500">{seat.admissionNumber}</p>
                        {sn && (
                          <p className="mt-1 text-[10px] font-semibold text-amber-800">
                            IEP{sn.extraTimeMinutes > 0 ? ` · +${sn.extraTimeMinutes}m` : ''}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          No seating plan generated for "{selectedExam}" yet. Select grades and click Generate Seating Plan.
        </div>
      )}

      <Modal
        open={roomModal}
        onClose={() => setRoomModal(false)}
        title="Add Exam Room"
      >
        <div className="space-y-3">
          <Field label="Room Name">
            <input
              className={inputClass}
              placeholder="e.g. Science Lab"
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Rows">
              <input
                type="number"
                min={1}
                max={30}
                className={inputClass}
                value={rowsCount}
                onChange={(e) => setRowsCount(Number(e.target.value) || 1)}
              />
            </Field>
            <Field label="Columns">
              <input
                type="number"
                min={1}
                max={30}
                className={inputClass}
                value={colsCount}
                onChange={(e) => setColsCount(Number(e.target.value) || 1)}
              />
            </Field>
          </div>
          <p className="text-xs text-slate-500">Capacity: {rowsCount * colsCount} desks</p>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setRoomModal(false)}>Cancel</Button>
            <Button disabled={busy || !roomName.trim()} onClick={() => void handleAddRoom()}>
              {busy ? 'Adding…' : 'Add Room'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
