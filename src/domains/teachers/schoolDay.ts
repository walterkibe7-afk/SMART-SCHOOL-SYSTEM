// The school day, the same for every class. Lessons start at one of these period times.
export interface Column {
  start: string;
  end: string;
  label: string;
  /** Set for a break, lunch or games: the word written down that column. */
  pause?: string;
}

const period = (label: string, start: string, end: string): Column => ({ label, start, end });

export const SCHOOL_DAY: Column[] = [
  period('1', '08:00', '08:40'),
  period('2', '08:40', '09:20'),
  period('3', '09:20', '10:00'),
  { label: 'Short Break', start: '10:00', end: '10:20', pause: 'Break' },
  period('4', '10:20', '11:00'),
  period('5', '11:00', '11:40'),
  period('6', '11:40', '12:20'),
  period('7', '12:20', '13:00'),
  { label: 'Lunch Break', start: '13:00', end: '14:00', pause: 'Lunch' },
  period('10', '14:00', '14:40'),
  period('11', '14:40', '15:20'),
  period('12', '15:20', '16:00'),
  { label: 'Games Time', start: '16:00', end: '17:00', pause: 'Games' },
];

/** When the 40-minute lesson starting at `start` ends, as HH:MM. */
export const lessonEnd = (start: string) => {
  const [hours, minutes] = start.split(':').map(Number);
  const end = hours * 60 + minutes + 40;
  return [Math.floor(end / 60), end % 60].map((part) => String(part).padStart(2, '0')).join(':');
};

/** The colour of each register mark, the same wherever marks are shown. */
export const MARK_FILL = {
  Present: 'bg-[#15803D] border-[#15803D] text-white',
  Late: 'bg-[#B45309] border-[#B45309] text-white',
  Absent: 'bg-[#B91C1C] border-[#B91C1C] text-white',
};

export const PERIODS = SCHOOL_DAY.filter((c) => !c.pause);
export const PERIOD_STARTS = PERIODS.map((c) => c.start);
