// The stops of one route. Each is set up once and then used by every pupil who gets on there.
import React, { useState } from 'react';
import { RouteStop, TransportRoute, pinOf, useSchool } from '../../data/schoolData';
import { Button, StatusLabel } from '../../components/ui';
import { PlaceDraft, PlacePicker, PlacesMap, noPlace } from '../../components/ui/MapPin';

const StopForm: React.FC<{ routeId: string; stop: RouteStop | null; onDone: () => void }> = ({ routeId, stop, onDone }) => {
  const { saveStop } = useSchool();
  const [draft, setDraft] = useState<PlaceDraft>(stop ? { lat: stop.lat, lng: stop.lng, landmark: stop.name } : noPlace);
  const [hidden, setHidden] = useState(stop?.private ?? false);
  const [error, setError] = useState('');
  const save = async () => {
    if (!draft.landmark.trim()) return setError('Give the stop a name.');
    const res = await saveStop(routeId, stop?.id ?? null, { name: draft.landmark.trim(), lat: draft.lat, lng: draft.lng, private: hidden });
    if (!res.ok) return setError(res.error ?? '');
    onDone();
  };
  return (
    <div className="space-y-3">
      <PlacePicker label={stop ? `Change ${stop.name}` : 'New stop'} textLabel="Stop name" placeholder="e.g. Clinic" value={draft} onChange={setDraft} />
      <label className="flex items-start gap-3 py-2 text-sm cursor-pointer">
        <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} className="w-5 h-5 accent-[#132A4A] shrink-0" />
        One family's own gate. Other parents will not see it, and the office puts the family on it.
      </label>
      {error && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onDone}>Cancel</Button>
        <Button onClick={() => void save()}>Save stop</Button>
      </div>
    </div>
  );
};

export const RouteStops: React.FC<{ route: TransportRoute }> = ({ route }) => {
  const { state, removeStop } = useSchool();
  const [editing, setEditing] = useState<RouteStop | 'new' | null>(null);
  const riders = state.students.filter((s) => s.transportRouteId === route.id && s.status === 'Active');
  const without = riders.filter((s) => !s.stopId);
  const places = route.stops.flatMap((s) => pinOf(s) ?? []);

  if (editing) return <StopForm routeId={route.id} stop={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />;
  return (
    <div className="space-y-4 text-sm">
      {places.length > 0 && <PlacesMap places={places} />}
      {route.stops.length === 0 && <p className="text-slate-600">This route has no stops yet.</p>}
      <ul className="divide-y divide-slate-100">
        {route.stops.map((stop) => {
          const morning = riders.filter((s) => s.stopId === stop.id);
          const evening = riders.filter((s) => s.eveningStopId === stop.id);
          return (
            <li key={stop.id} className="py-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-[#0C1C33]">{stop.name}{stop.private && ' · private'}</p>
                {stop.lat === null && <StatusLabel severity="amber">No pin yet</StatusLabel>}
              </div>
              <p className="text-[13px] text-slate-600">{morning.map((s) => s.name).join(', ') || 'No pupils'}</p>
              {evening.length > 0 && <p className="text-[13px] text-slate-600">Evening only: {evening.map((s) => s.name).join(', ')}</p>}
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setEditing(stop)}>{stop.lat === null ? 'Add pin' : 'Change'}</Button>
                {morning.length + evening.length === 0 && <Button size="sm" variant="ghost" onClick={() => removeStop(stop.id)}>Remove</Button>}
              </div>
            </li>
          );
        })}
      </ul>
      {without.length > 0 && (
        <p className="text-[#B45309]">No stop chosen yet: {without.map((s) => s.name).join(', ')}. The office sets it on Students &amp; Parents, or the parent asks for one.</p>
      )}
      <Button onClick={() => setEditing('new')}>Add stop</Button>
    </div>
  );
};
