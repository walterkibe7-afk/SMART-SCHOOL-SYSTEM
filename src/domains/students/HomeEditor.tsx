// Where the bus picks a pupil up and drops them: their home, as the office has it.
import React, { useState } from 'react';
import { Student, useSchool } from '../../data/schoolData';
import { Button } from '../../components/ui';
import { PlaceDraft, PlacePicker, noPlace, toPlace } from '../../components/ui/MapPin';

export const HomeEditor: React.FC<{ student: Student }> = ({ student }) => {
  const { setHome } = useSchool();
  const [draft, setDraft] = useState<PlaceDraft | null>(null);
  const [error, setError] = useState('');

  if (!draft) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><p className="text-[12px] text-slate-500">Pick-up point</p><p>{student.home?.landmark ?? 'Not recorded'}</p></div>
        <Button size="sm" variant="secondary" onClick={() => { setError(''); setDraft(student.home ?? noPlace); }}>
          {student.home ? 'View or change' : 'Add point'}
        </Button>
      </div>
    );
  }
  const save = async () => {
    const place = toPlace(draft);
    if (!place) return setError('The pick-up point needs both a pin on the map and a landmark.');
    const res = await setHome(student.id, place);
    if (!res.ok) return setError(res.error ?? '');
    setDraft(null);
  };
  return (
    <div className="space-y-3">
      <PlacePicker label="Pick-up point" value={draft} onChange={setDraft} />
      {error && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={() => setDraft(null)}>Cancel</Button>
        <Button onClick={() => void save()}>Save point</Button>
      </div>
    </div>
  );
};
