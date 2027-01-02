// Today's lessons from the timetable. Each register opens on its own page.
import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { formatDateDDMMYYYY, useSchool } from '../../data/schoolData';
import { Button, StatusLabel } from '../../components/ui';
import { lessonEnd } from '../teachers/schoolDay';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const LessonRegister: React.FC = () => {
  const { state, role, today, schoolTime, activeTeacherId } = useSchool();
  const navigate = useNavigate();
  const done: string | undefined = useLocation().state?.done;
  const day = DAYS[new Date(`${today}T12:00:00Z`).getUTCDay()];
  const lessons = state.timetable
    .filter((l) => l.day === day && (role !== 'Teacher' || l.teacherId === activeTeacherId))
    .sort((a, b) => a.period.localeCompare(b.period));
  const taken = (l: (typeof lessons)[number]) =>
    state.registerSubmissions.find(
      (r) => r.date === today && r.period === l.period && r.grade === l.grade && r.stream === l.stream,
    );

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div>
        <h3 className="text-base font-semibold text-[#0C1C33]">
          {role === 'Teacher' ? 'Your lessons today' : "Today's lessons"}
        </h3>
        <p className="text-[13px] text-slate-500 mt-0.5">{day} {formatDateDDMMYYYY(today)}</p>
      </div>

      {done && <p role="status" className="text-sm font-medium text-[#15803D]">{done}</p>}

      {lessons.length === 0 && (
        <p className="text-sm text-slate-600">
          {role === 'Teacher' && !activeTeacherId
            ? 'No teacher record has your email or phone number. Ask an Admin to add you on the Teachers screen.'
            : `There are no lessons on the timetable for ${day}.`}
        </p>
      )}

      <div className="divide-y divide-slate-100">
        {lessons.map((l) => {
          const saved = taken(l);
          const open = role !== 'Teacher' || (schoolTime >= l.period && schoolTime < lessonEnd(l.period));
          const go = () => navigate(`/register/${l.id}`);
          return (
            <div key={l.id} className="py-3 flex items-center justify-between gap-3">
              <p className="text-sm font-medium text-[#0C1C33]">
                <span className="font-mono mr-2">{l.period}</span>
                {l.subject} · Grade {l.grade} {l.stream}
              </p>
              {saved ? (
                <div className="flex flex-col sm:flex-row items-end sm:items-center gap-2">
                  <StatusLabel severity={saved.syncStatus === 'pending_offline' ? 'amber' : 'green'}>
                    {saved.syncStatus === 'pending_offline' ? 'Pending sync' : 'Register taken'}
                  </StatusLabel>
                  {open && (role === 'Admin' || saved.teacherId === activeTeacherId) && (
                    <Button size="sm" variant="secondary" onClick={go}>Edit</Button>
                  )}
                </div>
              ) : open ? (
                <Button size="sm" variant="secondary" onClick={go}>Take register</Button>
              ) : (
                <span className="text-[13px] text-slate-500 text-right">
                  {schoolTime < l.period ? `Opens at ${l.period}` : `Closed at ${lessonEnd(l.period)}. Ask an Admin.`}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
