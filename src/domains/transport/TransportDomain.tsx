import React, { useState } from 'react';
import {
  addDaysISO,
  daysUntil,
  formatDateDDMMYYYY,
  formatKES,
  getTodayISO,
  useSchool,
} from '../../data/schoolData';
import {
  Button,
  Field,
  Modal,
  PageHeader,
  SegmentedTabs,
  StatCard,
  StatusLabel,
  inputClass,
} from '../../components/ui';
import { RecordForm } from '../../components/ui/RecordForm';
import { RequestsTab } from './RequestsTab';
import { RouteStops } from './RouteStops';
import { TripsTab } from './TripsTab';

type Tab = 'buses' | 'routes' | 'requests' | 'trips';

export const TransportDomain: React.FC = () => {
  const { state, addRecord, startTrip, updateBusExpiry } = useSchool();
  const [tripError, setTripError] = useState('');
  const [tab, setTab] = useState<Tab>('buses');
  const [tripOpen, setTripOpen] = useState(false);
  const [stopsOf, setStopsOf] = useState('');
  const openRoute = state.routes.find((r) => r.id === stopsOf);
  const [busId, setBusId] = useState('');
  const [shift, setShift] = useState<'Morning' | 'Evening'>('Morning');

  const expiringSoon = state.buses.filter(
    (b) => daysUntil(b.insuranceExpiry) <= 30 || daysUntil(b.inspectionExpiry) <= 30,
  ).length;

  const start = async () => {
    const res = await startTrip(busId, shift);
    if (!res.ok) return setTripError(res.error ?? '');
    setTripOpen(false);
    setTab('trips');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Transport"
        subtitle="School buses, routes, drivers, trip log, and compliance expiry"
        domain="transport"
        action={
          <>
            <RecordForm
              button="Add route"
              title="Add route"
              fields={[
                { name: 'name', label: 'Route name' },
                { name: 'stops', label: 'Stops (comma separated)', optional: true },
                { name: 'morningDeparture', label: 'Morning departure', type: 'time' },
                { name: 'eveningDeparture', label: 'Evening departure', type: 'time' },
                { name: 'termFeeKES', label: 'Term fee (KES)', type: 'number' },
                { name: 'assignedBusId', label: 'Bus', type: 'select', optional: true, options: state.buses.map((b) => ({ value: b.id, label: b.regNumber })) },
              ]}
              onSave={(v) =>
                addRecord('routes', {
                  name: v.name, stopNames: v.stops.split(',').map((x) => x.trim()).filter(Boolean),
                  morningDeparture: v.morningDeparture, eveningDeparture: v.eveningDeparture,
                  termFeeKES: Number(v.termFeeKES), assignedBusId: v.assignedBusId,
                })
              }
            />
            <RecordForm
              button="Add bus"
              title="Add bus"
              fields={[
                { name: 'regNumber', label: 'Registration number' },
                { name: 'model', label: 'Model' },
                { name: 'capacity', label: 'Seats', type: 'number' },
                { name: 'driverName', label: 'Driver name' },
                { name: 'driverPhone', label: 'Driver phone' },
                { name: 'conductorName', label: 'Conductor', optional: true },
                { name: 'insuranceExpiry', label: 'Insurance expires', type: 'date' },
                { name: 'inspectionExpiry', label: 'Inspection expires', type: 'date' },
                { name: 'routeId', label: 'Route', type: 'select', optional: true, options: state.routes.map((r) => ({ value: r.id, label: r.name })) },
              ]}
              onSave={(v) =>
                addRecord('buses', {
                  regNumber: v.regNumber, model: v.model, capacity: Number(v.capacity),
                  driverName: v.driverName, driverPhone: v.driverPhone, conductorName: v.conductorName,
                  insuranceExpiry: v.insuranceExpiry, inspectionExpiry: v.inspectionExpiry,
                  routeId: v.routeId,
                })
              }
            />
            <Button variant="primary" size="sm" onClick={() => { setTripError(''); setTripOpen(true); }}>
              Start trip
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Active buses" value={String(state.buses.length)} sublabel="Isuzu & Coaster fleet" />
        <StatCard label="Routes" value={String(state.routes.length)} sublabel="Morning & evening shifts" />
        <StatCard label="Compliance due ≤30d" value={String(expiringSoon)} severity={expiringSoon > 0 ? 'red' : 'green'} />
      </div>

      <SegmentedTabs
        tabs={[
          { id: 'buses', label: 'Buses & Drivers', count: state.buses.length },
          { id: 'routes', label: 'Routes', count: state.routes.length },
          { id: 'requests', label: 'Requests', count: state.transportRequests.filter((r) => r.status === 'Pending').length },
          { id: 'trips', label: 'Trips', count: state.trips.filter((t) => !t.endedAt).length },
        ]}
        active={tab}
        onChange={(id) => setTab(id as Tab)}
      />

      {tab === 'buses' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {state.buses.map((b) => {
            const insDays = daysUntil(b.insuranceExpiry);
            const inspDays = daysUntil(b.inspectionExpiry);
            const route = state.routes.find((r) => r.id === b.routeId);
            return (
              <div key={b.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-lg font-semibold font-mono text-[#0C1C33]">{b.regNumber}</h3>
                    <p className="text-[13px] text-slate-600">{b.model} · {b.capacity} seats</p>
                  </div>
                  <StatusLabel severity={insDays <= 7 ? 'red' : insDays <= 30 || inspDays <= 30 ? 'amber' : 'green'}>
                    {insDays <= 7 ? 'Action required' : insDays <= 30 || inspDays <= 30 ? 'Renew soon' : b.status}
                  </StatusLabel>
                </div>

                <div className="grid grid-cols-2 gap-3 text-[13px] pt-3 border-t border-slate-100">
                  <div>
                    <p className="text-[12px] text-slate-500">Driver</p>
                    <p className="font-medium text-[#0C1C33]">{b.driverName}</p>
                    <p className="font-mono text-[12px] text-slate-500">{b.driverPhone}</p>
                  </div>
                  <div>
                    <p className="text-[12px] text-slate-500">Route</p>
                    <p className="font-medium text-[#0C1C33]">{route?.name ?? '—'}</p>
                    <p className="text-[12px] text-slate-500">Conductor: {b.conductorName}</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-slate-100">
                  <div className="p-3 bg-[#F6F7F9] rounded-lg">
                    <p className="text-[12px] text-slate-500">Insurance expiry</p>
                    <p className="font-mono tabular-nums font-semibold text-sm text-[#0C1C33] mt-0.5">
                      {formatDateDDMMYYYY(b.insuranceExpiry)}
                    </p>
                    <div className="mt-1 flex items-center justify-between">
                      <StatusLabel severity={insDays <= 7 ? 'red' : insDays <= 30 ? 'amber' : 'green'}>
                        {insDays} days left
                      </StatusLabel>
                      {insDays <= 30 && (
                        <button
                          type="button"
                          onClick={() => updateBusExpiry(b.id, 'insuranceExpiry', addDaysISO(getTodayISO(), 365))}
                          className="text-[12px] font-medium text-[#1B3A61] underline cursor-pointer"
                        >
                          Renew +1 yr
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="p-3 bg-[#F6F7F9] rounded-lg">
                    <p className="text-[12px] text-slate-500">NTSA inspection</p>
                    <p className="font-mono tabular-nums font-semibold text-sm text-[#0C1C33] mt-0.5">
                      {formatDateDDMMYYYY(b.inspectionExpiry)}
                    </p>
                    <div className="mt-1 flex items-center justify-between">
                      <StatusLabel severity={inspDays <= 7 ? 'red' : inspDays <= 30 ? 'amber' : 'green'}>
                        {inspDays} days left
                      </StatusLabel>
                      {inspDays <= 30 && (
                        <button
                          type="button"
                          onClick={() => updateBusExpiry(b.id, 'inspectionExpiry', addDaysISO(getTodayISO(), 180))}
                          className="text-[12px] font-medium text-[#1B3A61] underline cursor-pointer"
                        >
                          Mark passed
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'routes' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {state.routes.map((rt) => {
            const bus = state.buses.find((b) => b.id === rt.assignedBusId);
            const studentsOnRoute = state.students.filter((s) => s.transportRouteId === rt.id && s.status === 'Active').length;
            return (
              <div key={rt.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-base font-semibold text-[#0C1C33]">{rt.name}</h3>
                  <span className="font-mono tabular-nums text-sm font-semibold text-[#132A4A]">
                    {formatKES(rt.termFeeKES)}/term
                  </span>
                </div>
                <p className="text-[13px] text-slate-600">{rt.stops.map((s) => s.name).join(' → ')}</p>
                <div className="pt-3 border-t border-slate-100 flex flex-wrap gap-x-4 gap-y-1 text-[13px] font-mono tabular-nums text-slate-600">
                  <span>AM {rt.morningDeparture} EAT</span>
                  <span>PM {rt.eveningDeparture} EAT</span>
                  <span>Bus {bus?.regNumber ?? 'not set'}</span>
                  <span>{studentsOnRoute} pupils</span>
                </div>
                <Button size="sm" variant="secondary" onClick={() => setStopsOf(rt.id)}>Stops</Button>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'requests' && <RequestsTab />}
      {tab === 'trips' && <TripsTab />}

      <Modal open={Boolean(openRoute)} onClose={() => setStopsOf('')} title={`Stops · ${openRoute?.name ?? ''}`}>
        {openRoute && <RouteStops route={openRoute} />}
      </Modal>

      <Modal open={tripOpen} onClose={() => setTripOpen(false)} title="Start a bus trip">
        <div className="space-y-4">
          <p className="text-sm text-slate-600">Every pupil on the bus's route is listed, ready to be marked on and off.</p>
          <Field label="Bus">
            <select value={busId} onChange={(e) => setBusId(e.target.value)} className={inputClass}>
              <option value="">Select…</option>
              {state.buses.map((b) => (
                <option key={b.id} value={b.id}>{b.regNumber} — {state.routes.find((r) => r.id === b.routeId)?.name ?? 'no route'}</option>
              ))}
            </select>
          </Field>
          <Field label="Trip">
            <select value={shift} onChange={(e) => setShift(e.target.value as 'Morning' | 'Evening')} className={inputClass}>
              <option value="Morning">Morning, to school</option>
              <option value="Evening">Evening, to home</option>
            </select>
          </Field>
          {tripError && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{tripError}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setTripOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={!busId} onClick={() => void start()}>Start trip</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
