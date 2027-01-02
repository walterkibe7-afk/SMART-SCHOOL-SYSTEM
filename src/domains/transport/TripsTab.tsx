// Today's bus trips. Whoever is on the bus marks each pupil, and their parent sees it at once.
import React, { useState } from 'react';
import { BusTrip, RideStatus, formatDateDDMMYYYY, formatTimeEAT, pinOf, stopOf, useSchool } from '../../data/schoolData';
import { Button, Field, Modal, StatusLabel, inputClass } from '../../components/ui';
import { LiveBus } from '../../components/ui/MapPin';
import { useBusPositions } from '../../data/busPositions';

const box = 'bg-white border border-slate-200 rounded-xl';

/** What to call each step, which depends on where the bus is going. */
export const rideLabel = (status: RideStatus, shift: BusTrip['shift']) =>
  status === 'Dropped off' && shift === 'Morning' ? 'At school' : status;

export const TripsTab: React.FC = () => {
  const { state, markRide, endTrip } = useSchool();
  const [ending, setEnding] = useState<BusTrip | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const running = state.trips.filter((t) => !t.endedAt);
  const positions = useBusPositions(running.length > 0);
  /** The places the bus has still to reach. */
  const ahead = (t: BusTrip) => {
    const left = t.pupils
      .filter((p) => p.status === 'Waiting' || (t.shift === 'Evening' && p.status === 'On bus'))
      .map((p) => stopOf(state.students.find((s) => s.id === p.studentId), state.routes, t.shift)?.id);
    return (state.routes.find((r) => r.id === t.routeId)?.stops ?? []).flatMap((stop) => {
      const pupils = left.filter((id) => id === stop.id).length;
      const pin = pinOf(stop);
      return pupils && pin ? [{ ...pin, name: `${stop.name}: ${pupils} ${pupils === 1 ? 'pupil' : 'pupils'}` }] : [];
    });
  };
  const finished = state.trips.filter((t) => t.endedAt);

  const finish = async () => {
    if (!ending) return;
    const res = await endTrip(ending.id, note.trim());
    if (!res.ok) return setError(res.error ?? '');
    setEnding(null);
    setNote('');
  };

  return (
    <div className="space-y-4">
      {running.length === 0 && (
        <p className="text-sm text-slate-600">No bus is on the road. Start a trip to mark pupils on and off.</p>
      )}
      {running.map((t) => (
        <section key={t.id} className={box}>
          <div className="p-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200">
            <div>
              <h2 className="text-base font-semibold text-[#0C1C33]">{t.routeName} · {t.shift}</h2>
              <p className="text-[13px] text-slate-600">
                {t.regNumber} · {t.driverName} · started {formatTimeEAT(t.startedAt)}
                {t.date < state.trips[0].date && ` on ${formatDateDDMMYYYY(t.date)}`}
              </p>
              <p className="text-[13px] text-slate-600">
                {t.pupils.filter((p) => p.status === 'On bus').length} on the bus, {t.pupils.filter((p) => p.status === 'Waiting').length} waiting
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => { setError(''); setEnding(t); }}>
              {t.shift === 'Morning' ? 'Arrived at school' : 'End trip'}
            </Button>
          </div>
          <div className="p-4 border-b border-slate-200">
            <LiveBus position={positions.find((p) => p.tripId === t.id)} places={ahead(t)} />
          </div>
          <ul className="divide-y divide-slate-100">
            {t.pupils.map((p) => (
              <li key={p.studentId} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-[#0C1C33]">
                    {p.studentName}
                    <span className="font-normal text-slate-600"> · {stopOf(state.students.find((s) => s.id === p.studentId), state.routes, t.shift)?.name ?? 'no stop'}</span>
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusLabel severity={p.status === 'Dropped off' ? 'green' : p.status === 'Not riding' ? 'red' : 'amber'}>
                      {rideLabel(p.status, t.shift)}
                      {p.status === 'On bus' && p.boardedAt && ` since ${formatTimeEAT(p.boardedAt)}`}
                      {p.status === 'Dropped off' && p.droppedAt && ` at ${formatTimeEAT(p.droppedAt)}`}
                    </StatusLabel>
                    {p.pendingSync && <StatusLabel severity="amber">Pending sync</StatusLabel>}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {p.status === 'Waiting' && (
                    <>
                      <Button size="sm" onClick={() => markRide(t.id, p.studentId, 'On bus')}>On the bus</Button>
                      <Button size="sm" variant="secondary" onClick={() => markRide(t.id, p.studentId, 'Not riding')}>Not riding</Button>
                    </>
                  )}
                  {p.status === 'On bus' && (
                    <Button size="sm" onClick={() => markRide(t.id, p.studentId, 'Dropped off')}>
                      {t.shift === 'Morning' ? 'At school' : 'Dropped off'}
                    </Button>
                  )}
                  {p.status !== 'Waiting' && (
                    <Button size="sm" variant="ghost" onClick={() => markRide(t.id, p.studentId, p.status === 'Dropped off' ? 'On bus' : 'Waiting')}>
                      Undo
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {finished.length > 0 && (
        <section className={`${box} overflow-hidden`}>
          <h2 className="px-4 py-3 text-base font-semibold text-[#0C1C33] border-b border-slate-200">Finished in the last 30 days</h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {finished.map((t) => (
              <li key={t.id} className="px-4 py-3">
                <p className="font-medium text-[#0C1C33]">{formatDateDDMMYYYY(t.date)} · {t.shift} · {t.routeName}</p>
                <p className="text-[13px] text-slate-600">
                  {t.regNumber} · {formatTimeEAT(t.startedAt)} to {t.endedAt && formatTimeEAT(t.endedAt)} · {t.pupils.filter((p) => p.status === 'Dropped off').length} of {t.pupils.length} pupils carried
                </p>
                {t.note && <p className="text-[13px] text-slate-600">{t.note}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <Modal open={Boolean(ending)} onClose={() => setEnding(null)} title={ending?.shift === 'Morning' ? 'Arrived at school' : 'End trip'}>
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            {ending?.shift === 'Morning'
              ? 'Everyone on the bus will be marked as at school, and anyone still waiting as not riding.'
              : 'Check the bus is empty. Anyone still waiting will be marked as not riding.'}
          </p>
          <Field label="Note (optional)" hint="Staff only.">
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className={inputClass} />
          </Field>
          {error && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEnding(null)}>Cancel</Button>
            <Button onClick={() => void finish()}>Confirm</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
