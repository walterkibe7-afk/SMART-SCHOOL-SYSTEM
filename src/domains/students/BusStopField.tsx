// Puts a pupil at a bus stop, which also says which route they ride.
import React from 'react';
import { Student, formatKES, useSchool } from '../../data/schoolData';
import { Button, Field, inputClass } from '../../components/ui';

export const BusStopField: React.FC<{ student: Student }> = ({ student }) => {
  const { state, assignStudent } = useSchool();
  const route = state.routes.find((r) => r.id === student.transportRouteId);
  const sibling = state.students.find(
    (s) => s.id !== student.id && s.status === 'Active' && s.stopId && s.guardianIds.some((g) => student.guardianIds.includes(g)),
  );
  const theirRoute = state.routes.find((r) => r.id === sibling?.transportRouteId);
  const theirStop = theirRoute?.stops.find((s) => s.id === sibling?.stopId);
  /** Brothers and sisters who ride a route other than this one. */
  const apartFrom = (routeId: string) =>
    state.students
      .filter((s) => s.id !== student.id && s.status === 'Active' && s.transportRouteId && s.transportRouteId !== routeId)
      .filter((s) => s.guardianIds.some((g) => student.guardianIds.includes(g)))
      .map((s) => `${s.name} rides ${state.routes.find((r) => r.id === s.transportRouteId)?.name}`);
  const apart = route ? apartFrom(route.id) : [];

  const choose = (stopId: string) => {
    if (!stopId) return assignStudent(student.id, { transportRouteId: null });
    const next = state.routes.find((r) => r.stops.some((s) => s.id === stopId));
    const others = next && next.id !== route?.id ? apartFrom(next.id) : [];
    if (others.length === 0) return assignStudent(student.id, { stopId });
    // There is no splitting a family: they all move, or nobody does.
    if (!window.confirm(`${others.join(', ')}. Brothers and sisters ride the same route. Move all of them to ${next?.name}?`)) return;
    assignStudent(student.id, { stopId, moveFamily: true });
  };

  return (
    <div className="space-y-3">
      <Field label="Bus stop">
        <select
          value={student.stopId ?? (route ? 'none' : '')}
          onChange={(e) => choose(e.target.value)}
          className={inputClass}
        >
          <option value="">Self drop-off</option>
          {route && !student.stopId && <option value="none" disabled>{route.name}, no stop chosen yet</option>}
          {state.routes.map((r) => (
            <optgroup key={r.id} label={`${r.name} · ${formatKES(r.termFeeKES)}`}>
              {r.stops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </optgroup>
          ))}
        </select>
      </Field>
      {route && student.stopId && (
        <Field label="Evening stop">
          <select
            value={student.eveningStopId ?? ''}
            onChange={(e) => assignStudent(student.id, { stopId: student.stopId ?? '', eveningStopId: e.target.value || null })}
            className={inputClass}
          >
            <option value="">Same as the morning</option>
            {route.stops.filter((s) => s.id !== student.stopId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
      )}
      {apart.length > 0 && (
        <p className="p-3 bg-[#FDF6EC] rounded-lg text-[13px] text-[#0C1C33]">Same family, different bus: {apart.join(', ')}.</p>
      )}
      {sibling && theirStop && sibling.stopId !== student.stopId && (
        <div className="p-3 bg-[#F6F7F9] rounded-lg space-y-2">
          <p className="text-[13px]">{sibling.name}, from the same family, uses {theirStop.name}, {theirRoute?.name}.</p>
          <Button size="sm" variant="secondary" onClick={() => assignStudent(student.id, { stopId: theirStop.id, eveningStopId: sibling.eveningStopId })}>
            Use the same stop
          </Button>
        </div>
      )}
    </div>
  );
};
