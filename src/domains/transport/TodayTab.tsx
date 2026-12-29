// The day's logistics: for each route, is there a bus, do the pupils fit, has it gone, and what needs fixing.
import React from 'react';
import { BusTrip, daysUntil, formatDateDDMMYYYY, useSchool } from '../../data/schoolData';
import { StatusLabel } from '../../components/ui';

export const TodayTab: React.FC = () => {
  const { state, today } = useSchool();

  if (state.routes.length === 0) return <p className="text-sm text-slate-600">No routes yet. Add one to begin.</p>;

  const routes = state.routes.map((route) => {
    const bus = state.buses.find((b) => b.id === route.assignedBusId);
    const riders = state.students.filter((s) => s.transportRouteId === route.id && s.status === 'Active');
    const trips = state.trips.filter((t) => t.routeId === route.id);
    const noStop = riders.filter((s) => !s.stopId).length;
    const problems: string[] = [];
    if (!bus) problems.push('No bus');
    else {
      if (riders.length > bus.capacity) problems.push(`${riders.length - bus.capacity} more pupils than seats`);
      for (const [what, date] of [['Insurance', bus.insuranceExpiry], ['Inspection', bus.inspectionExpiry]] as const) {
        const days = daysUntil(date);
        if (days < 0) problems.push(`${what} has expired`);
        else if (days <= 30) problems.push(`${what} expires in ${days} days`);
      }
    }
    if (noStop) problems.push(`${noStop} ${noStop === 1 ? 'pupil has' : 'pupils have'} no stop`);
    for (const t of trips.filter((t) => !t.endedAt && t.date < today)) {
      problems.push(`Trip of ${formatDateDDMMYYYY(t.date)} was never finished`);
    }
    return { route, bus, riders: riders.length, problems, trips: trips.filter((t) => t.date === today) };
  });

  const status = (trips: BusTrip[], shift: BusTrip['shift'], leaves: string) => {
    const trip = trips.find((t) => t.shift === shift);
    const aboard = trip?.pupils.filter((p) => p.status === 'On bus').length ?? 0;
    return (
      <div className="rounded-lg bg-[#F6F7F9] p-3">
        <p className="text-[12px] text-slate-500">{shift} · {leaves}</p>
        <p className="text-sm font-semibold text-[#0C1C33]">
          {!trip ? 'Not started' : trip.endedAt ? '✓ Done' : `On the road · ${aboard} on board`}
        </p>
      </div>
    );
  };

  const troubled = routes.filter((r) => r.problems.length > 0).length;

  return (
    <div className="space-y-4">
      <p className="text-base font-medium text-[#0C1C33]">
        {troubled === 0 ? 'All routes are ready.' : `${troubled} of ${routes.length} routes need attention.`}
      </p>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {routes.map(({ route, bus, riders, problems, trips }) => (
          <section key={route.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-lg font-semibold text-[#0C1C33]">{route.name}</h2>
              <StatusLabel severity={problems.length ? 'amber' : 'green'}>{problems.length ? 'Check' : 'Ready'}</StatusLabel>
            </div>
            {bus && (
              <>
                <p className="text-sm text-slate-700">
                  <span className="font-mono">{bus.regNumber}</span> · {bus.driverName} ·{' '}
                  <a className="underline" href={`tel:${bus.driverPhone}`}>{bus.driverPhone}</a>
                </p>
                <div>
                  <p className="text-[13px] text-slate-600">{riders} pupils · {bus.capacity} seats</p>
                  <div className="mt-1 h-2 rounded-full bg-slate-100 overflow-hidden" aria-hidden="true">
                    <div
                      className={`h-full ${riders > bus.capacity ? 'bg-[#B91C1C]' : 'bg-[#132A4A]'}`}
                      style={{ width: `${Math.min(100, (riders / Math.max(1, bus.capacity)) * 100)}%` }}
                    />
                  </div>
                </div>
              </>
            )}
            <div className="grid grid-cols-2 gap-2">
              {status(trips, 'Morning', route.morningDeparture)}
              {status(trips, 'Evening', route.eveningDeparture)}
            </div>
            {problems.length > 0 && (
              <ul className="list-disc pl-5 text-sm text-[#92400E]">
                {problems.map((p) => <li key={p}>{p}</li>)}
              </ul>
            )}
          </section>
        ))}
      </div>
    </div>
  );
};
