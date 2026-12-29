// The driver's one screen: start the trip, tap pupils on and off, finish. Big buttons, few words.
import React, { useState } from 'react';
import { Bus, BusTrip, RideStatus, formatDateDDMMYYYY, stopOf, useSchool } from '../../data/schoolData';
import { Button, Modal } from '../../components/ui';
import { PlacesMap } from '../../components/ui/MapPin';
import { Sharing, useShareLocation } from '../../data/busPositions';

type Shift = BusTrip['shift'];
type Rider = BusTrip['pupils'][number];

const card = 'bg-white border border-slate-200 rounded-xl';
const big = 'w-full min-h-[64px] !text-lg';

const SHARING: Record<Sharing, string> = {
  starting: 'Finding where the bus is…',
  sharing: 'Parents can see where the bus is. Keep this screen open.',
  insecure: 'This phone cannot share its location from this web address. Tell the transport office.',
  blocked: 'Location is blocked. Allow it for this site in your browser, then open this page again.',
  'no-fix': 'The phone cannot find where it is. Check that location is turned on.',
  'not-sent': 'The location did not send. Trying again.',
};

const BusPanel: React.FC<{ bus: Bus }> = ({ bus }) => {
  const { state, today, startTrip, markRide, endTrip } = useSchool();
  const [busy, setBusy] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState('');
  const [mapOf, setMapOf] = useState('');

  const route = state.routes.find((r) => r.id === bus.routeId);
  const mine = state.trips.filter((t) => t.busId === bus.id);
  const trip = mine.find((t) => !t.endedAt);
  // A trip left open from an earlier day must not follow the driver around.
  const sharing = useShareLocation(trip?.date === today ? trip.id : undefined);
  const doneToday = (shift: Shift) => mine.some((t) => t.shift === shift && t.date === today && t.endedAt);

  const run = async (action: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true);
    setError('');
    const res = await action();
    setBusy(false);
    if (!res.ok) setError(res.error ?? 'That did not work. Try again.');
    return res.ok;
  };

  /** Pupils under the stop they use, in the order the bus reaches the stops. */
  const groups = (t: BusTrip) => {
    const at = (p: Rider) => stopOf(state.students.find((s) => s.id === p.studentId), state.routes, t.shift)?.id;
    const stops = route?.stops ?? [];
    const ordered = t.shift === 'Evening' ? [...stops].reverse() : stops;
    return [
      ...ordered.map((s) => ({ id: s.id, name: s.name, pupils: t.pupils.filter((p) => at(p) === s.id) })),
      { id: 'none', name: 'No stop set', pupils: t.pupils.filter((p) => !stops.some((s) => s.id === at(p))) },
    ].filter((g) => g.pupils.length > 0);
  };

  const count = (status: RideStatus) => trip?.pupils.filter((p) => p.status === status).length ?? 0;

  /** Where this pupil is picked up and dropped, with a map on asking. */
  const point = (p: Rider) => {
    const home = state.students.find((s) => s.id === p.studentId)?.home;
    if (!home) return null;
    const open = mapOf === p.studentId;
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <p className="text-base text-slate-700">{home.landmark}</p>
          <Button variant="ghost" aria-expanded={open} onClick={() => setMapOf(open ? '' : p.studentId)}>
            {open ? 'Hide map' : 'Map'}
          </Button>
        </div>
        {open && <PlacesMap places={[{ place: home, name: p.studentName }]} />}
      </div>
    );
  };

  const row = (t: BusTrip, p: Rider) => (
    <li key={p.studentId} className="px-4 py-3 space-y-2">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-lg font-medium text-[#0C1C33]">{p.studentName}</p>
          {p.status !== 'Waiting' && (
            <p className={`text-sm font-medium ${p.status === 'Not riding' ? 'text-[#B91C1C]' : 'text-emerald-700'}`}>
              {p.status === 'On bus' ? '✓ On the bus' : p.status === 'Not riding' ? 'Not coming' : t.shift === 'Morning' ? '✓ At school' : '✓ Got off'}
            </p>
          )}
        </div>
        {p.status !== 'Waiting' && (
          <Button variant="ghost" onClick={() => markRide(t.id, p.studentId, p.status === 'Dropped off' ? 'On bus' : 'Waiting')}>
            Undo
          </Button>
        )}
      </div>
      {point(p)}
      {p.status === 'Waiting' && (
        <div className="grid grid-cols-3 gap-2">
          <Button className="col-span-2 min-h-[56px] !text-base" onClick={() => markRide(t.id, p.studentId, 'On bus')}>Got on</Button>
          <Button variant="secondary" className="min-h-[56px]" onClick={() => markRide(t.id, p.studentId, 'Not riding')}>Not coming</Button>
        </div>
      )}
      {p.status === 'On bus' && t.shift === 'Evening' && (
        <Button className="w-full min-h-[56px] !text-base" onClick={() => markRide(t.id, p.studentId, 'Dropped off')}>Got off</Button>
      )}
    </li>
  );

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-semibold text-[#0C1C33]">{route?.name ?? 'No route yet'}</h1>
        <p className="text-slate-600">Bus {bus.regNumber}</p>
      </header>

      {error && <p role="alert" className="text-base font-medium text-[#B91C1C]">{error}</p>}

      {trip ? (
        <>
          {trip.date < today && (
            <p className="rounded-lg bg-[#FDF6EC] p-3 text-base text-[#0C1C33]">
              The trip from {formatDateDDMMYYYY(trip.date)} was never finished. Finish it to start a new one.
            </p>
          )}
          {trip.date === today && (
            <p
              role="status"
              className={`rounded-lg p-3 text-base ${sharing === 'sharing' ? 'bg-emerald-50 text-emerald-800' : 'bg-[#FDF6EC] text-[#0C1C33]'}`}
            >
              {SHARING[sharing]}
            </p>
          )}
          <p className="text-lg text-[#0C1C33]" aria-live="polite">
            <strong>{count('On bus')}</strong> on the bus · <strong>{count('Waiting')}</strong> waiting
          </p>
          {groups(trip).map((group) => (
            <section key={group.id} className={`${card} overflow-hidden`}>
              {/* A lone "No stop set" heading says nothing. */}
              {(group.id !== 'none' || groups(trip).length > 1) && (
                <h2 className="px-4 py-2 bg-slate-100 text-sm font-semibold text-slate-700">{group.name}</h2>
              )}
              <ul className="divide-y divide-slate-100">{group.pupils.map((p) => row(trip, p))}</ul>
            </section>
          ))}
          <Button className={big} variant="secondary" onClick={() => { setError(''); setFinishing(true); }}>
            {trip.shift === 'Morning' ? 'We are at school' : 'Finish trip'}
          </Button>
          <Modal open={finishing} onClose={() => setFinishing(false)} title={trip.shift === 'Morning' ? 'At school?' : 'Finish trip?'}>
            <div className="space-y-4">
              <p className="text-base text-slate-700">
                {trip.shift === 'Morning'
                  ? 'Everyone on the bus will be marked as at school. Anyone still waiting will be marked as not coming.'
                  : 'Check every seat first. Anyone still waiting will be marked as not coming.'}
              </p>
              {error && <p role="alert" className="text-base font-medium text-[#B91C1C]">{error}</p>}
              <Button className={big} disabled={busy} onClick={() => void run(() => endTrip(trip.id, '')).then((ok) => ok && setFinishing(false))}>
                Yes, finish
              </Button>
              <Button className="w-full min-h-[48px]" variant="secondary" onClick={() => setFinishing(false)}>Not yet</Button>
            </div>
          </Modal>
        </>
      ) : !route ? (
        <p className="text-slate-700">Your bus has no route. Ask the transport office.</p>
      ) : (
        <div className="space-y-3">
          {(['Morning', 'Evening'] as const).map((shift) =>
            doneToday(shift) ? (
              <p key={shift} className={`${card} p-4 text-center text-lg text-emerald-700`}>✓ {shift} trip done</p>
            ) : (
              <Button key={shift} className={big} disabled={busy} onClick={() => void run(() => startTrip(bus.id, shift))}>
                Start {shift.toLowerCase()} trip
              </Button>
            ),
          )}
        </div>
      )}
    </div>
  );
};

export const DriverPortal: React.FC = () => {
  const { state } = useSchool();
  return (
    <div className="max-w-md mx-auto space-y-8">
      {state.buses.length === 0 ? (
        <p className="text-lg text-slate-700">
          No bus has your phone number. Ask the transport office to check the driver phone on your bus.
        </p>
      ) : (
        state.buses.map((bus) => <BusPanel key={bus.id} bus={bus} />)
      )}
    </div>
  );
};
