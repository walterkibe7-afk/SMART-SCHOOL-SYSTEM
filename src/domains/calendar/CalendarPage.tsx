// The school's year: term dates, holidays, exam weeks and events. An Admin enters them.
import React, { useState } from 'react';
import { CalendarEntry, useSchool } from '../../data/schoolData';
import { Button, PageHeader } from '../../components/ui';
import { RecordForm, toOptions } from '../../components/ui/RecordForm';
import { CalendarList, comingUp } from './CalendarList';

export const CalendarPage: React.FC = () => {
  const { state, role, today, addCalendarEntry, removeCalendarEntry } = useSchool();
  const [error, setError] = useState('');
  const admin = role === 'Admin';
  const upcoming = comingUp(state.calendar, today);
  const past = state.calendar.filter((e) => e.ends < today).reverse();

  const remove = (entry: CalendarEntry) =>
    admin && (
      <Button
        size="sm"
        variant="ghost"
        onClick={async () => {
          if (window.confirm(`Remove "${entry.title}" from the calendar?`)) setError((await removeCalendarEntry(entry.id)).error ?? '');
        }}
      >
        Remove
      </Button>
    );

  const save = (kind: CalendarEntry['kind']) => async (v: Record<string, string>) =>
    (await addCalendarEntry({ kind, title: v.title, starts: v.starts, ends: v.ends || v.starts })).error;
  const dates = [
    { name: 'starts', label: 'Starts', type: 'date' as const },
    { name: 'ends', label: 'Ends (same day if left empty)', type: 'date' as const, optional: true },
  ];

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader
        title="School calendar"
        domain="exams"
        subtitle="Exams cannot be set on a holiday, or outside term once a year's terms are entered."
        action={
          admin && (
            <>
              <RecordForm button="Add term" title="Add term dates" onSave={save('Term')}
                fields={[{ name: 'title', label: 'Term', type: 'select', options: toOptions(['Term 1', 'Term 2', 'Term 3']) },
                  dates[0], { name: 'ends', label: 'Ends', type: 'date' }]} />
              {(['Holiday', 'Exam week', 'Event'] as const).map((kind) => (
                <RecordForm key={kind} button={`Add ${kind.toLowerCase()}`} title={`Add ${kind.toLowerCase()}`} onSave={save(kind)}
                  fields={[{ name: 'title', label: 'Name' }, ...dates]} />
              ))}
            </>
          )
        }
      />
      {error && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{error}</p>}

      <section className="bg-white border border-slate-200 rounded-xl p-4">
        <h2 className="text-base font-semibold text-[#0C1C33]">Coming up</h2>
        {upcoming.length === 0 && <p className="mt-2 text-sm text-slate-600">Nothing entered yet.</p>}
        <CalendarList entries={upcoming} action={remove} />
      </section>

      {past.length > 0 && (
        <details className="bg-white border border-slate-200 rounded-xl p-4">
          <summary className="cursor-pointer text-sm font-semibold text-[#0C1C33]">Earlier ({past.length})</summary>
          <CalendarList entries={past} action={remove} />
        </details>
      )}
    </div>
  );
};
