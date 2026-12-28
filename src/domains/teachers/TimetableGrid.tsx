// The week as a printed school timetable: days down the side, periods across the top,
// breaks as full-height columns and double lessons joined together.
import React, { useState } from 'react';
import { Printer } from 'lucide-react';
import { TimetableSlot, useSchool } from '../../data/schoolData';
import { Column, PERIOD_STARTS, SCHOOL_DAY } from './schoolDay';
import { Button, inputClass } from '../../components/ui';

const DAYS: TimetableSlot['day'][] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

const CODES: Record<string, string> = {
  'creative activities': 'CAC',
  'creative arts': 'ART',
  'pastoral programme': 'PPI',
  'religious education': 'REL',
  'science and technology': 'SCI',
  'social studies': 'SST',
};
export const codeFor = (subject: string) => CODES[subject.toLowerCase()] ?? subject.slice(0, 3).toUpperCase();

const cell = 'border border-slate-900 text-center align-middle';

const columns = SCHOOL_DAY;

const Grid: React.FC<{ lessons: TimetableSlot[]; showClass: boolean }> = ({ lessons, showClass }) => {
  const at = (day: string, column?: Column) =>
    column && !column.pause ? lessons.find((l) => l.day === day && l.period === column.start) : undefined;

  return (
    <table className="w-full table-fixed border-collapse text-black min-w-[820px] print:min-w-0">
      <thead>
        <tr>
          <th scope="col" className={`${cell} w-12`}><span className="sr-only">Day</span></th>
          {columns.map((c) => (
            <th key={c.start} scope="col" className={`${cell} py-1.5 text-[12px] font-bold leading-tight`}>
              {c.label}
              <span className="block text-[10px] font-semibold tabular-nums">{c.start} - {c.end}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {DAYS.map((day, row) => (
          <tr key={day} className="h-16">
            <th scope="row" className={`${cell} text-[12px] font-bold`}>
              <abbr title={day} className="no-underline">{day.slice(0, 2).toUpperCase()}</abbr>
            </th>
            {columns.map((c, i) => {
              if (c.pause) {
                return row === 0 && (
                  <td key={c.start} rowSpan={DAYS.length} className={`${cell} bg-slate-50`}>
                    <span className="inline-block text-[12px] font-bold [writing-mode:vertical-rl] rotate-180">
                      {c.pause}
                    </span>
                  </td>
                );
              }
              const lesson = at(day, c);
              const same = (other?: TimetableSlot) =>
                Boolean(lesson && other && other.subject === lesson.subject && other.grade === lesson.grade &&
                  other.stream === lesson.stream && other.teacherId === lesson.teacherId);
              // Already drawn as part of the lesson before it
              if (same(at(day, columns[i - 1]))) return null;
              let span = 1;
              while (same(at(day, columns[i + span]))) span += 1;
              return (
                <td key={c.start} colSpan={span} className={`${cell} px-0.5`}>
                  {lesson && (
                    <>
                      <abbr title={lesson.subject} className="block text-[15px] font-extrabold no-underline">
                        {codeFor(lesson.subject)}
                      </abbr>
                      {showClass && (
                        <span className="block text-[11px] leading-tight text-slate-600">Grade {lesson.grade} {lesson.stream}</span>
                      )}
                      {span > 1 && (
                        <span className="block text-[10px] font-semibold text-[#15803D]">
                          {span === 2 ? 'Double Lesson' : `${span} Lessons`}
                        </span>
                      )}
                    </>
                  )}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
};

export const TimetableGrid: React.FC = () => {
  const { state, role, activeTeacherId } = useSchool();
  // A teacher has their own timetable, and that of the class they are in charge of.
  const classes = state.streams.filter((s) => role === 'Admin' || (s.classTeacherId !== '' && s.classTeacherId === activeTeacherId));
  const teachers = role === 'Admin' ? state.teachers : state.teachers.filter((t) => t.id === activeTeacherId);
  const [picked, setPicked] = useState('');

  const fallback = role === 'Admin' ? classes[0] && `class:${classes[0].id}` : teachers[0] && `teacher:${teachers[0].id}`;
  const shownClass = classes.find((c) => `class:${c.id}` === (picked || fallback));
  const shownTeacher = teachers.find((t) => `teacher:${t.id}` === (picked || fallback));
  if (!shownClass && !shownTeacher) return <p className="text-sm text-slate-600">No timetable to show yet.</p>;

  const lessons = state.timetable.filter((l) =>
    shownClass ? l.grade === shownClass.grade && l.stream === shownClass.stream : l.teacherId === shownTeacher!.id,
  );
  // Lessons at a time that is not a period would otherwise vanish without a word
  const unplaced = lessons.filter((l) => !PERIOD_STARTS.includes(l.period));
  const key = [...new Map(lessons.map((l) => [l.subject, l.teacherName])).entries()].sort(([a], [b]) => a.localeCompare(b));

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        {classes.length + teachers.length > 1 && <select
          aria-label="Timetable"
          className={`${inputClass} sm:max-w-sm`}
          value={picked || fallback}
          onChange={(e) => setPicked(e.target.value)}
        >
          {role === 'Admin' ? (
            <>
              <optgroup label="Classes">
                {classes.map((c) => <option key={c.id} value={`class:${c.id}`}>Grade {c.grade} {c.stream}</option>)}
              </optgroup>
              <optgroup label="Teachers">
                {teachers.map((t) => <option key={t.id} value={`teacher:${t.id}`}>{t.name}</option>)}
              </optgroup>
            </>
          ) : (
            <>
              {teachers.map((t) => <option key={t.id} value={`teacher:${t.id}`}>My lessons</option>)}
              {classes.map((c) => <option key={c.id} value={`class:${c.id}`}>My class: Grade {c.grade} {c.stream}</option>)}
            </>
          )}
        </select>}
        <Button variant="secondary" size="sm" disabled={lessons.length === 0} onClick={() => window.print()}>
          <Printer className="w-4 h-4" />
          Print
        </Button>
      </div>

      <div className="print-sheet bg-white border border-slate-200 rounded-xl p-4 space-y-3 overflow-x-auto">
        <div className="text-center text-black">
          <h2 className="text-lg font-bold">
            {shownClass ? `Grade ${shownClass.grade} ${shownClass.stream} Timetable` : `${shownTeacher!.name} Timetable`}
          </h2>
          {shownClass && (
            <p className="text-[13px]">
              Class teacher: {shownClass.classTeacherName || 'Not assigned'} · {shownClass.room}
            </p>
          )}
        </div>

        {unplaced.length > 0 && (
          <p role="alert" className="text-sm text-[#B91C1C] text-center">
            Not shown, because they do not start at a period time: {unplaced.map((l) => `${l.day} ${l.period} ${l.subject}`).join(', ')}
          </p>
        )}
        {lessons.length === 0 && <p className="text-sm text-slate-600 text-center">No lessons on the timetable yet.</p>}
        {lessons.length > 0 && <Grid lessons={lessons} showClass={!shownClass} />}

        {key.length > 0 && (
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-black">
            {key.map(([subject, teacher]) => (
              <li key={subject}><strong>{codeFor(subject)}</strong> {subject}{shownClass && ` (${teacher})`}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
