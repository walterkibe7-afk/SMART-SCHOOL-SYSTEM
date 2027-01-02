// A parent asks for transport once, for one child or several together: the area, then the pick-up and
// drop-off point pinned inside it. After that only the school changes either.
import React, { useState } from 'react';
import { Student, formatKES, pinOf, useSchool } from '../../data/schoolData';
import { Button, Field, Modal, StatusLabel, inputClass } from '../../components/ui';
import { PlaceDraft, PlacePicker, noPlace, toPlace } from '../../components/ui/MapPin';

const RequestForm: React.FC<{ child: Student; family: Student[]; onDone: () => void }> = ({ child, family, onDone }) => {
  const { state, requestTransport } = useSchool();
  // A brother or sister already riding settles the route, and their stop is the likely one.
  const rider = state.students.find((c) => c.status === 'Active' && c.transportRouteId && c.guardianIds.some((g) => child.guardianIds.includes(g)));
  const like = rider ?? child;
  const [ids, setIds] = useState([child.id]);
  // While a brother or sister rides with a point, the others share it.
  const settled = state.students.find((c) => c.status === 'Active' && c.transportRouteId && c.home && c.guardianIds.some((g) => child.guardianIds.includes(g)))?.home;
  const [pin, setPin] = useState<PlaceDraft>(child.home ?? noPlace);
  const [stopId, setStopId] = useState(like.stopId ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const route = state.routes.find((r) => r.stops.some((s) => s.id === stopId));
  const area = route?.stops.find((s) => s.id === stopId);
  const chosen = family.filter((c) => ids.includes(c.id));
  const extra = route ? chosen.reduce((sum, c) => sum + route.termFeeKES - c.transportFeeKES, 0) : 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ids.length === 0) return setError('Choose at least one child.');
    if (!route) return setError('Choose your area.');
    const home = settled ? undefined : toPlace(pin) ?? undefined;
    if (!settled && !home) return setError('Pin the pick-up point on the map and describe it.');
    setBusy(true);
    setError('');
    const res = await requestTransport({ studentIds: ids, stopId, eveningStopId: null, home });
    setBusy(false);
    if (!res.ok) return setError(res.error ?? '');
    onDone();
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      {family.length > 1 && (
        <fieldset>
          <legend className="text-[13px] font-medium text-slate-700 mb-1.5">Who is it for?</legend>
          {family.map((c) => (
            <label key={c.id} className="flex items-center gap-3 min-h-[44px] text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={ids.includes(c.id)}
                onChange={(e) => setIds(e.target.checked ? [...ids, c.id] : ids.filter((id) => id !== c.id))}
                className="w-5 h-5 accent-[#132A4A]"
              />
              {c.name}
            </label>
          ))}
        </fieldset>
      )}
      <Field label="Area" hint="If your area is not listed, ask the transport office to add it.">
        {/* A pin belongs to its area, so another area starts again. */}
        <select value={stopId} onChange={(e) => { setStopId(e.target.value); setPin(noPlace); }} className={inputClass}>
          <option value="">Select…</option>
          {state.routes.filter((r) => r.stops.length > 0 && (!rider || r.id === rider.transportRouteId)).map((r) => (
            <optgroup key={r.id} label={`${r.name} · ${formatKES(r.termFeeKES)} a term`}>
              {r.stops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </optgroup>
          ))}
        </select>
      </Field>
      {route && (
        <>
          {settled ? (
            <p className="text-sm text-slate-700">Same pick-up point as your other child: {settled.landmark}.</p>
          ) : (
            <PlacePicker label={`Pick-up and drop-off point in ${area?.name}`} value={pin} onChange={setPin} near={area && pinOf(area)?.place} />
          )}
          <p className="text-[13px] text-slate-600">Leaves at {route.morningDeparture} and {route.eveningDeparture}.</p>
          <p className="p-3 bg-[#F6F7F9] rounded-lg text-sm text-slate-700">
            {extra === 0
              ? "This does not change this term's fees. The transport office approves the request first."
              : `Once the transport office approves, this term's fees ${extra < 0 ? 'go down' : 'go up'} by ${formatKES(Math.abs(extra))}${chosen.length > 1 ? ` for ${chosen.length} children` : ''}.`}
            {' '}Only the school can change the area or the pin afterwards.
          </p>
        </>
      )}
      {error && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onDone}>Cancel</Button>
        <Button type="submit" disabled={busy}>Send request</Button>
      </div>
    </form>
  );
};

// For a child the school put on the bus before a point was pinned.
const PinPickup: React.FC = () => {
  const { pinPickup } = useSchool();
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState<PlaceDraft>(noPlace);
  const [error, setError] = useState('');

  const save = async () => {
    const home = toPlace(pin);
    if (!home) return setError('Pin the point on the map and describe it.');
    const res = await pinPickup(home);
    if (!res.ok) return setError(res.error ?? '');
    setOpen(false);
  };

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>Pin pick-up point</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Pick-up and drop-off point">
        <div className="space-y-4">
          <PlacePicker label="Where should the bus stop for your child?" value={pin} onChange={setPin} />
          <p className="text-[13px] text-slate-600">You pin this once. Only the school can change it afterwards.</p>
          {error && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => void save()}>Save</Button>
          </div>
        </div>
      </Modal>
    </>
  );
};

export const TransportRequest: React.FC<{ child: Student; family: Student[] }> = ({ child, family }) => {
  const { state, cancelTransport } = useSchool();
  const [open, setOpen] = useState(false);
  const latestOf = (id: string) => state.transportRequests.find((r) => r.studentIds.includes(id));
  const latest = latestOf(child.id);
  const route = state.routes.find((r) => r.id === latest?.routeId);
  const stop = route?.stops.find((s) => s.id === latest?.stopId);
  const asked = [stop?.name, route?.name].filter(Boolean).join(', ');
  // A rider's stop is the school's to change, and a child whose request is still waiting cannot be in another.
  const free = family.filter((c) => c.status === 'Active' && !c.transportRouteId && latestOf(c.id)?.status !== 'Pending');

  return (
    <div className="space-y-3">
      {latest?.status === 'Pending' && (
        <>
          <StatusLabel severity="amber">
            Your request for {asked}{latest.studentIds.length > 1 && ` (${latest.studentIds.length} children)`} is waiting for the transport office
          </StatusLabel>
          <div><Button size="sm" variant="secondary" onClick={() => cancelTransport(latest.id)}>Cancel request</Button></div>
        </>
      )}
      {latest?.status === 'Declined' && (
        <p className="text-sm text-[#B45309]">Your request for {asked} was declined: {latest.reason}</p>
      )}
      {latest?.status !== 'Pending' && child.status === 'Active' && !child.transportRouteId && state.routes.some((r) => r.stops.length > 0) && (
        <Button size="sm" onClick={() => setOpen(true)}>
          Request school transport
        </Button>
      )}
      {child.status === 'Active' && child.transportRouteId && !family.some((c) => c.transportRouteId && c.home) && <PinPickup />}
      <Modal open={open} onClose={() => setOpen(false)} title="School transport">
        <RequestForm child={child} family={free} onDone={() => setOpen(false)} />
      </Modal>
    </div>
  );
};
