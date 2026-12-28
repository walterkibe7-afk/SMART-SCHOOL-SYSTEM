import React from 'react';
import { CalendarEntry, formatDateDDMMYYYY } from '../../data/schoolData';

/** What has not finished yet. The server sends entries in date order. */
export const comingUp = (entries: CalendarEntry[], today: string) => entries.filter((e) => e.ends >= today);

export const CalendarList: React.FC<{ entries: CalendarEntry[]; action?: (entry: CalendarEntry) => React.ReactNode }> = ({ entries, action }) => (
  <ul className="divide-y divide-slate-100">
    {entries.map((e) => (
      <li key={e.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-[#0C1C33]">{e.title}</p>
          <p className="text-[13px] text-slate-600">
            {e.kind} · <span className="font-mono tabular-nums">{formatDateDDMMYYYY(e.starts)}{e.ends !== e.starts && ` – ${formatDateDDMMYYYY(e.ends)}`}</span>
          </p>
        </div>
        {action?.(e)}
      </li>
    ))}
  </ul>
);
