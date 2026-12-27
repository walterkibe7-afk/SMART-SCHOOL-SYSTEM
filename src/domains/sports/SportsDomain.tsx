import React, { useState } from 'react';
import { addDaysISO, formatDateDDMMYYYY, getTodayISO, useSchool } from '../../data/schoolData';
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

type Tab = 'teams' | 'fixtures' | 'equipment';

export const SportsDomain: React.FC = () => {
  const { state, recordFixtureResult, addFixture } = useSchool();
  const [tab, setTab] = useState<Tab>('teams');
  const [addOpen, setAddOpen] = useState(false);
  const [teamName, setTeamName] = useState(state.sportsTeams[0]?.name ?? '');
  const [opponent, setOpponent] = useState('');
  const [venue, setVenue] = useState('Mlimani Field A');
  const [date, setDate] = useState(addDaysISO(getTodayISO(), 7));
  const [time, setTime] = useState('14:30 EAT');

  const [resultId, setResultId] = useState<string | null>(null);
  const [resultText, setResultText] = useState('');

  const handleAddFixture = () => {
    if (!opponent.trim()) return;
    addFixture({ teamName, opponent: opponent.trim(), venue, date, time });
    setOpponent('');
    setAddOpen(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sports"
        subtitle="School teams, fixtures and results, and sports equipment"
        domain="sports"
        action={<Button variant="primary" size="sm" onClick={() => setAddOpen(true)}>Add fixture</Button>}
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Active teams" value={String(state.sportsTeams.length)} />
        <StatCard label="Upcoming fixtures" value={String(state.sportsFixtures.filter((f) => f.status === 'Upcoming').length)} />
        <StatCard
          label="Equipment to replace"
          value={String(state.sportsEquipment.filter((e) => e.condition === 'Replace').length)}
          severity={state.sportsEquipment.some((e) => e.condition === 'Replace') ? 'amber' : 'green'}
        />
      </div>

      <SegmentedTabs
        tabs={[
          { id: 'teams', label: 'Teams', count: state.sportsTeams.length },
          { id: 'fixtures', label: 'Fixtures & Results', count: state.sportsFixtures.length },
          { id: 'equipment', label: 'Equipment', count: state.sportsEquipment.length },
        ]}
        active={tab}
        onChange={(id) => setTab(id as Tab)}
      />

      {tab === 'teams' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {state.sportsTeams.map((tm) => (
            <div key={tm.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-base font-semibold text-[#0C1C33]">{tm.name}</h3>
                <span className="text-[13px] text-slate-500">{tm.sport}</span>
              </div>
              <p className="text-[13px] text-slate-600">{tm.ageGroup} · {tm.playerCount} players</p>
              <p className="text-[13px] text-slate-700 pt-2 border-t border-slate-100">
                Coach: <span className="font-medium">{tm.coachName}</span> · Captain: <span className="font-medium">{tm.captainName}</span>
              </p>
            </div>
          ))}
        </div>
      )}

      {tab === 'fixtures' && (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {state.sportsFixtures.map((fx) => (
            <div key={fx.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-[#0C1C33]">{fx.teamName} vs {fx.opponent}</p>
                <p className="text-[13px] font-mono tabular-nums text-slate-600 mt-0.5">
                  {formatDateDDMMYYYY(fx.date)} · {fx.time} · {fx.venue}
                </p>
              </div>
              <div className="shrink-0">
                {fx.status === 'Completed' ? (
                  <StatusLabel severity="green">{fx.result}</StatusLabel>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setResultId(fx.id);
                      setResultText('');
                    }}
                  >
                    Record result
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'equipment' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
                  <th className="py-3 px-4">Item</th>
                  <th className="py-3 px-4">Sport</th>
                  <th className="py-3 px-4 text-right">Qty</th>
                  <th className="py-3 px-4">Condition</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {state.sportsEquipment.map((eq) => (
                  <tr key={eq.id}>
                    <td className="py-3 px-4 font-medium text-[#0C1C33]">{eq.item}</td>
                    <td className="py-3 px-4 text-slate-600">{eq.sport}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{eq.quantity}</td>
                    <td className="py-3 px-4">
                      <StatusLabel severity={eq.condition === 'Good' ? 'green' : eq.condition === 'Fair' ? 'amber' : 'red'}>
                        {eq.condition}
                      </StatusLabel>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Schedule fixture">
        <div className="space-y-4">
          <Field label="Team">
            <select value={teamName} onChange={(e) => setTeamName(e.target.value)} className={inputClass}>
              {state.sportsTeams.map((t) => <option key={t.id} value={t.name}>{t.name}</option>)}
            </select>
          </Field>
          <Field label="Opponent"><input value={opponent} onChange={(e) => setOpponent(e.target.value)} className={inputClass} placeholder="e.g. Strathmore Junior" /></Field>
          <Field label="Venue"><input value={venue} onChange={(e) => setVenue(e.target.value)} className={inputClass} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} /></Field>
            <Field label="Time (EAT)"><input value={time} onChange={(e) => setTime(e.target.value)} className={inputClass} /></Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleAddFixture}>Save fixture</Button>
          </div>
        </div>
      </Modal>

      <Modal open={Boolean(resultId)} onClose={() => setResultId(null)} title="Record match result">
        <div className="space-y-4">
          <Field label="Final result">
            <input value={resultText} onChange={(e) => setResultText(e.target.value)} placeholder="e.g. Won 3 – 1" className={inputClass} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setResultId(null)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => {
                if (resultId && resultText.trim()) recordFixtureResult(resultId, resultText.trim());
                setResultId(null);
              }}
            >
              Save result
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
