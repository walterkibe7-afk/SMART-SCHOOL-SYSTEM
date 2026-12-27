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

type Tab = 'buses' | 'routes' | 'trips';

export const TransportDomain: React.FC = () => {
  const { state, addRecord, addTripLog, updateBusExpiry } = useSchool();
  const [tripError, setTripError] = useState('');
  const [tab, setTab] = useState<Tab>('buses');
  const [tripOpen, setTripOpen] = useState(false);
  const [busId, setBusId] = useState('');
  const [shift, setShift] = useState<'Morning' | 'Evening'>('Morning');
  const [carried, setCarried] = useState('');
  const [note, setNote] = useState('');

  const expiringSoon = state.buses.filter(
    (b) => daysUntil(b.insuranceExpiry) <= 30 || daysUntil(b.inspectionExpiry) <= 30,
  ).length;

  const logTrip = () => {
    const bus = state.buses.find((b) => b.id === busId);
    const route = state.routes.find((r) => r.id === bus?.routeId);
    if (!bus) return setTripError('Select a bus.');
    if (!route) return setTripError('That bus has no route. Add a route and assign the bus to it.');
    setTripError('');
    addTripLog({
      date: getTodayISO(),
      busId: bus.id,
      regNumber: bus.regNumber,
      routeName: route.name,
      shift,
      departureTime: shift === 'Morning' ? route.morningDeparture : route.eveningDeparture,
      arrivalTime: shift === 'Morning' ? '07:32' : '16:50',
      studentsCarried: Number(carried) || 0,
      driverName: bus.driverName,
      note: note.trim() || 'Completed without incident.',
    });
    setNote('');
    setTripOpen(false);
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
                  name: v.name, stops: v.stops.split(',').map((x) => x.trim()).filter(Boolean),
                  morningDeparture: v.morningDeparture, eveningDeparture: v.eveningDeparture,
                  termFeeKES: Number(v.termFeeKES), assignedBusId: v.assignedBusId,
                }, 'Transport', v.name)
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
                  routeId: v.routeId, status: 'Active',
                }, 'Transport', v.regNumber)
              }
            />
            <Button variant="primary" size="sm" onClick={() => setTripOpen(true)}>
              Log trip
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
          { id: 'trips', label: 'Trip Log', count: state.tripLogs.length },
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
                <p className="text-[13px] text-slate-600">{rt.stops.join(' → ')}</p>
                <div className="pt-3 border-t border-slate-100 flex flex-wrap gap-x-4 gap-y-1 text-[13px] font-mono tabular-nums text-slate-600">
                  <span>AM {rt.morningDeparture} EAT</span>
                  <span>PM {rt.eveningDeparture} EAT</span>
                  <span>Bus {bus?.regNumber}</span>
                  <span>{studentsOnRoute} pupils</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'trips' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">Date</th>
                  <th className="py-3 px-4 whitespace-nowrap">Bus</th>
                  <th className="py-3 px-4 whitespace-nowrap">Route</th>
                  <th className="py-3 px-4 whitespace-nowrap">Shift</th>
                  <th className="py-3 px-4 whitespace-nowrap">Times (EAT)</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Pupils</th>
                  <th className="py-3 px-4">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {state.tripLogs.map((tr) => (
                  <tr key={tr.id}>
                    <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">{formatDateDDMMYYYY(tr.date)}</td>
                    <td className="py-3 px-4 font-mono font-medium text-[#132A4A] whitespace-nowrap">{tr.regNumber}</td>
                    <td className="py-3 px-4 whitespace-nowrap">{tr.routeName}</td>
                    <td className="py-3 px-4 whitespace-nowrap">{tr.shift}</td>
                    <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">{tr.departureTime} – {tr.arrivalTime}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right whitespace-nowrap">{tr.studentsCarried}</td>
                    <td className="py-3 px-4 text-slate-600 min-w-[180px]">{tr.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={tripOpen} onClose={() => setTripOpen(false)} title="Log bus trip">
        <div className="space-y-4">
          <Field label="Bus">
            <select value={busId} onChange={(e) => setBusId(e.target.value)} className={inputClass}>
              <option value="">Select…</option>
              {state.buses.map((b) => <option key={b.id} value={b.id}>{b.regNumber} — {b.driverName}</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Shift">
              <select value={shift} onChange={(e) => setShift(e.target.value as 'Morning' | 'Evening')} className={inputClass}>
                <option value="Morning">Morning</option>
                <option value="Evening">Evening</option>
              </select>
            </Field>
            <Field label="Students carried">
              <input type="number" value={carried} onChange={(e) => setCarried(e.target.value)} className={inputClass} />
            </Field>
          </div>
          <Field label="Trip note">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Traffic, stops, arrival note..." className={inputClass} />
          </Field>
          {tripError && <p className="text-sm font-medium text-[#B91C1C]">{tripError}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setTripOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={logTrip}>Save trip</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
