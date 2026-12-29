// What parents have asked for. Approving puts the children on the route together and charges it.
import React, { useState } from 'react';
import { TransportRequest, formatDateTimeEAT, formatKES, pinOf, useSchool } from '../../data/schoolData';
import { Button, Field, Modal, StatusLabel, inputClass } from '../../components/ui';
import { PlacesMap } from '../../components/ui/MapPin';

const box = 'bg-white border border-slate-200 rounded-xl';

export const RequestsTab: React.FC = () => {
  const { state, decideTransport } = useSchool();
  const [openId, setOpenId] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const waiting = state.transportRequests.filter((r) => r.status === 'Pending').reverse();
  const decided = state.transportRequests.filter((r) => r.status !== 'Pending').slice(0, 20);

  const details = (r: TransportRequest) => {
    const pupils = state.students.filter((s) => r.studentIds.includes(s.id));
    const route = state.routes.find((x) => x.id === r.routeId);
    const bus = state.buses.find((b) => b.routeId === r.routeId);
    const riders = state.students.filter((s) => s.transportRouteId === r.routeId && s.status === 'Active').length;
    return {
      names: pupils.map((p) => p.name).join(', '),
      route,
      morning: route?.stops.find((s) => s.id === r.stopId),
      evening: route?.stops.find((s) => s.id === r.eveningStopId),
      joining: pupils.filter((p) => p.status === 'Active' && p.transportRouteId !== r.routeId).length,
      free: bus && Math.max(0, bus.capacity - riders),
    };
  };
  const open = waiting.find((r) => r.id === openId);
  const shown = open && details(open);

  const decide = async (decision: 'Approved' | 'Declined') => {
    if (!open) return;
    if (decision === 'Declined' && !reason.trim()) return setError('Write a reason. The parent will see it.');
    setBusy(true);
    const res = await decideTransport(open.id, decision, reason.trim());
    setBusy(false);
    if (!res.ok) return setError(res.error ?? '');
    setOpenId('');
  };

  return (
    <div className="space-y-4">
      {waiting.length === 0 && <p className="text-sm text-slate-600">No requests are waiting. Parents send them from their portal.</p>}
      {waiting.length > 0 && (
        <ul className={`${box} divide-y divide-slate-100`}>
          {waiting.map((r) => {
            const d = details(r);
            return (
              <li key={r.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-[#0C1C33]">{d.names}</p>
                  <p className="text-[13px] text-slate-600">
                    {d.morning?.name}, {d.route?.name} · {d.joining ? `${d.joining} new to the route` : 'New stop, same route'} · {r.requestedBy} · {formatDateTimeEAT(r.requestedAt)}
                  </p>
                </div>
                <Button size="sm" onClick={() => { setReason(''); setError(''); setOpenId(r.id); }}>Review</Button>
              </li>
            );
          })}
        </ul>
      )}

      {decided.length > 0 && (
        <section className={`${box} overflow-hidden`}>
          <h2 className="px-4 py-3 text-base font-semibold text-[#0C1C33] border-b border-slate-200">Latest decisions</h2>
          <ul className="divide-y divide-slate-100">
            {decided.map((r) => (
              <li key={r.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{details(r).names} · {details(r).route?.name}{r.reason && ` · ${r.reason}`}</span>
                <StatusLabel severity={r.status === 'Approved' ? 'green' : 'amber'}>{r.status}</StatusLabel>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Modal open={Boolean(open)} onClose={() => setOpenId('')} title={shown?.names ?? ''}>
        {shown && (
          <div className="space-y-4 text-sm">
            {[shown.morning, shown.evening].some((s) => s && pinOf(s)) && (
              <PlacesMap places={[shown.morning, shown.evening].flatMap((s) => (s && pinOf(s)) ?? [])} />
            )}
            <p><span className="font-semibold">Route:</span> {shown.route?.name}</p>
            <p><span className="font-semibold">Morning stop:</span> {shown.morning?.name}</p>
            <p><span className="font-semibold">Evening stop:</span> {shown.evening?.name ?? 'Same stop'}</p>
            <p>
              {shown.free === undefined ? 'This route has no bus yet.' : `Seats needed: ${shown.joining}. Free: ${shown.free}.`}{' '}
              {shown.joining > 0 ? `Adds ${formatKES(shown.joining * (shown.route?.termFeeKES ?? 0))} for this term.` : 'No new charge.'}
            </p>
            {open!.apart.length > 0 && (
              <p className="p-3 bg-[#FDF6EC] rounded-lg text-[#0C1C33]">Cannot approve: {open!.apart.join(', ')}. The parent must ask for all their children who ride the bus.</p>
            )}
            <Field label="Reason" hint="Needed when declining. The parent sees it.">
              <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className={inputClass} />
            </Field>
            {error && <p role="alert" className="font-medium text-[#B91C1C]">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={busy} onClick={() => void decide('Declined')}>Decline</Button>
              <Button disabled={busy || open!.apart.length > 0} onClick={() => void decide('Approved')}>Approve</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
