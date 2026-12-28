// Subjects grouped into departments, which the database does by itself when a subject first gets a
// teacher. A teacher belongs to the department of each subject they teach, so often to several.
// Exam supervisors are picked from the subject's department first.
import React, { useState } from 'react';
import { useSchool } from '../../data/schoolData';
import { Button } from '../../components/ui';
import { RecordForm, toOptions } from '../../components/ui/RecordForm';

export const DepartmentsTab: React.FC = () => {
  const { state, addDepartment, removeDepartment } = useSchool();
  const [error, setError] = useState('');
  const placed = new Set(state.departments.flatMap((d) => d.subjects.map((s) => s.toLowerCase())));
  const free = [...new Set(state.classSubjects.map((x) => x.subject))].filter((s) => !placed.has(s.toLowerCase())).sort();
  const membersOf = (subjects: string[]) => {
    const lower = new Set(subjects.map((s) => s.toLowerCase()));
    return [...new Set(state.classSubjects.filter((x) => lower.has(x.subject.toLowerCase())).map((x) => x.teacherName))].sort();
  };

  return (
    <div className="space-y-4">
      <p className="text-[13px] text-slate-600">
        Departments fill themselves from the subjects taught, and teachers join every department they teach in.
        To group subjects your own way, remove a department and add your own.
      </p>
      <RecordForm
        button="Add department"
        title="Add a department"
        fields={[
          { name: 'name', label: 'Name, such as Languages' },
          { name: 'subjects', label: 'Its subjects', type: 'multi', options: toOptions(free) },
        ]}
        onSave={async (v) => (await addDepartment(v.name, v.subjects.split(','))).error}
      />
      {free.length > 0 && <p className="text-[13px] text-slate-600">In no department yet: {free.join(', ')}.</p>}
      {error && <p role="alert" className="text-sm font-medium text-[#B91C1C]">{error}</p>}
      {state.departments.length === 0 && <p className="text-sm text-slate-600">No departments yet.</p>}
      {state.departments.map((d) => (
        <section key={d.id} className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#0C1C33]">{d.name}</h2>
              <p className="text-[13px] text-slate-600">{d.subjects.join(', ')}</p>
            </div>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                if (window.confirm(`Remove the ${d.name} department?`)) setError((await removeDepartment(d.id)).error ?? '');
              }}
            >
              Remove
            </Button>
          </div>
          <p className="mt-2 text-sm text-slate-700">
            <span className="font-medium">Teachers: </span>{membersOf(d.subjects).join(', ') || 'none yet'}
          </p>
        </section>
      ))}
    </div>
  );
};
