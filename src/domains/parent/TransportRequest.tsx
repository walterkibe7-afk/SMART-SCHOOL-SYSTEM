// A parent asks for a bus stop, for one child or several together. The school sets the stops once, so nobody
// is asked for a pin, and a stop stays the child's from term to term.
import React, { useState } from 'react';
import { Student, formatKES, pinOf, useSchool } from '../../data/schoolData';
import { Button, Field, Modal, StatusLabel, inputClass } from '../../components/ui';
import { PlacesMap } from '../../components/ui/MapPin';

const RequestForm: React.FC<{ child: Student; family: Student[]; onDone: () => void }> = ({ child, family, onDone }) => {
  const { state, requestTransport } = useSchool();
  // A brother's or sister's stop is the likely one.
  const like = child.stopId ? child : family.find((c) => c.stopId) ?? child;
  const [ids, setIds] = useState(() =>
    family.filter((c) => c.id === child.id || (child.stopId && c.stopId === child.stopId)).map((c) => c.id),
  );
  const [stopId, setStopId] = useState(like.stopId ?? '');
  const [eveningStopId, setEveningStopId] = useState(like.eveningStopId ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const route = state.routes.find((r) => r.stops.some((s) => s.id === stopId));
  const shown = route?.stops.filter((s) => s.id === stopId || s.id === eveningStopId) ?? [];
  const places = shown.flatMap((s) => pinOf(s) ?? []);
  const chosen = family.filter((c) => ids.includes(c.id));
  const joining = route ? chosen.filter((c) => c.transportRouteId !== route.id) : [];
  const extra = route ? joining.reduce((sum, c) => sum + route.termFeeKES - c.transportFeeKES, 0) : 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ids.length === 0) return setError('Choose at least one child.');
    if (!route) return setError('Choose a stop.');
    setBusy(true);
    setError('');
    const res = await requestTransport({ studentIds: ids, stopId, eveningStopId: eveningStopId || null });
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
      <Field label="Bus stop" hint="If no stop is near you, ask the transport office to add one.">
        <select value={stopId} onChange={(e) => { setStopId(e.target.value); setEveningStopId(''); }} className={inputClass}>
          <option value="">Select…</option>
          {state.routes.filter((r) => r.stops.length > 0).map((r) => (
            <optgroup key={r.id} label={`${r.name} · ${formatKES(r.termFeeKES)} a term`}>
              {r.stops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </optgroup>
          ))}
        </select>
      </Field>
      {route && (
        <>
          <Field label="Evening stop">
            <select value={eveningStopId} onChange={(e) => setEveningStopId(e.target.value)} className={inputClass}>
              <option value="">Same as the morning</option>
              {route.stops.filter((s) => s.id !== stopId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          {places.length > 0 && <PlacesMap places={places} />}
          <p className="text-[13px] text-slate-600">Leaves at {route.morningDeparture} and {route.eveningDeparture}.</p>
          <p className="p-3 bg-[#F6F7F9] rounded-lg text-sm text-slate-700">
            {joining.length === 0
              ? 'This does not change your fees. The transport office approves the new stop first.'
              : `Once the transport office approves, this term's fees ${extra < 0 ? 'go down' : 'go up'} by ${formatKES(Math.abs(extra))}${joining.length > 1 ? ` for ${joining.length} children` : ''}.`}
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

export const TransportRequest: React.FC<{ child: Student; family: Student[] }> = ({ child, family }) => {
  const { state, cancelTransport } = useSchool();
  const [open, setOpen] = useState(false);
  const latestOf = (id: string) => state.transportRequests.find((r) => r.studentIds.includes(id));
  const latest = latestOf(child.id);
  const route = state.routes.find((r) => r.id === latest?.routeId);
  const stop = route?.stops.find((s) => s.id === latest?.stopId);
  const asked = [stop?.name, route?.name].filter(Boolean).join(', ');
  // A child whose request is still waiting cannot be in another.
  const free = family.filter((c) => c.status === 'Active' && latestOf(c.id)?.status !== 'Pending');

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
      {latest?.status !== 'Pending' && child.status === 'Active' && state.routes.some((r) => r.stops.length > 0) && (
        <Button size="sm" onClick={() => setOpen(true)}>
          {child.transportRouteId ? 'Change bus stop' : 'Request school transport'}
        </Button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="School transport">
        <RequestForm child={child} family={free} onDone={() => setOpen(false)} />
      </Modal>
    </div>
  );
};
