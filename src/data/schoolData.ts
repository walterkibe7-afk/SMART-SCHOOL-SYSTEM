import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

// ============================================================================
// 1. CORE TYPES & ROLES
// ============================================================================

export type UserRole =
  | 'Admin'
  | 'Registrar'
  | 'Teacher'
  | 'Bursar'
  | 'Exams officer'
  | 'Transport officer'
  | 'Kitchen manager'
  | 'Sports master'
  | 'Store keeper'
  | 'Librarian'
  | 'Parent';

export const ALL_ROLES: UserRole[] = [
  'Admin',
  'Registrar',
  'Teacher',
  'Bursar',
  'Exams officer',
  'Transport officer',
  'Kitchen manager',
  'Sports master',
  'Store keeper',
  'Librarian',
  'Parent',
];

export type GradeLevel = 1 | 2 | 3 | 4 | 5 | 6;
export type StreamName = 'Blue' | 'Yellow';
export type StudentStatus = 'Active' | 'Transferred out' | 'Withdrawn';
export type KemisStatus = 'Not registered' | 'Registered' | 'Needs fixing';
export type AttendanceMark = 'Present' | 'Absent' | 'Late';
export type DomainKey =
  | 'registration'
  | 'finance'
  | 'teachers'
  | 'transport'
  | 'students'
  | 'kitchen'
  | 'sports'
  | 'uniform'
  | 'books'
  | 'library'
  | 'exams'
  | 'parent'
  | 'audit';

export type StatusSeverity = 'green' | 'amber' | 'red';

export type GradingSystem = 'CBC' | '844';
export type CBCLevel =
  | 'Exceeding Expectations'
  | 'Meeting Expectations'
  | 'Approaching Expectations'
  | 'Below Expectations';

// STRICT Class Record projection: ONLY these 7 fields may ever appear in the Class Record view.
export interface ClassRecord {
  admissionNumber: string;
  name: string;
  grade: GradeLevel;
  stream: StreamName;
  year: number;
  term: string;
  status: StudentStatus;
}

// KEMIS Record (Registrar & Admin only)
export interface KemisRecord {
  admissionNumber: string;
  upi: string;
  status: KemisStatus;
  dateRegistered: string; // YYYY-MM-DD or ''
  note: string;
}

// Full student entity (never exposed in Class Record view!)
export interface Student {
  id: string;
  admissionNumber: string;
  name: string;
  gender: 'M' | 'F';
  grade: GradeLevel;
  stream: StreamName;
  year: number;
  term: string;
  status: StudentStatus;
  dateAdmitted: string; // YYYY-MM-DD
  passedInterview: boolean;
  guardianId: string;
  transportRouteId: string | null;
  boardingStatus: 'Day' | 'Lunch Program';
  healthNote: string;
  disciplineNote: string;
  feeBalanceKES: number;
  termFeeKES: number;
  feePaidKES: number;
  kemis: KemisRecord;
}

export interface StreamConfig {
  id: string;
  grade: GradeLevel;
  stream: StreamName;
  capacity: number;
  classTeacherId: string;
  room: string;
}

export interface Guardian {
  id: string;
  name: string;
  relationship: 'Mother' | 'Father' | 'Guardian';
  phone: string; // +2547...
  email: string;
  location: string;
  studentIds: string[];
}

export interface SmsMessage {
  id: string;
  recipientName: string;
  phone: string;
  message: string;
  category: 'Fees' | 'Attendance' | 'Transport' | 'General' | 'Exams';
  sentAt: string; // ISO
  sentBy: string;
  status: 'Delivered' | 'Queued offline' | 'Failed';
}

export interface SchoolNotice {
  id: string;
  titleEn: string;
  titleSw: string;
  bodyEn: string;
  bodySw: string;
  date: string; // YYYY-MM-DD
  audience: 'All Parents' | 'Upper Primary' | 'Lower Primary' | 'Transport';
}

export interface RegisterEntry {
  admissionNumber: string;
  studentName: string;
  status: AttendanceMark;
}

export interface RegisterCorrection {
  id: string;
  correctedBy: string;
  correctedAt: string; // ISO
  reason: string;
  changedCount: number;
}

export interface RegisterSubmission {
  id: string;
  date: string; // YYYY-MM-DD
  lesson: string; // e.g., 'Lesson 1 (08:00)'
  grade: GradeLevel;
  stream: StreamName;
  teacherId: string;
  teacherName: string;
  submittedAt: string; // ISO
  syncStatus: 'synced' | 'pending_offline';
  entries: RegisterEntry[];
  corrections: RegisterCorrection[];
}

// Finance
export interface FeeStructure {
  id: string;
  grade: GradeLevel;
  term: string;
  tuitionKES: number;
  mealsKES: number;
  activityKES: number;
  booksLevyKES: number;
  transportKES: number;
}

export interface FeeInvoice {
  id: string;
  invoiceNumber: string;
  studentId: string;
  admissionNumber: string;
  studentName: string;
  grade: GradeLevel;
  term: string;
  totalKES: number;
  paidKES: number;
  dueDate: string; // YYYY-MM-DD
  status: 'Paid' | 'Partial' | 'Overdue';
}

export interface MpesaPayment {
  id: string;
  receiptCode: string; // e.g. TKJ4829P1L
  paybill: string; // 408210
  accountNumber: string; // Admission number or mistaken text
  payerName: string;
  payerPhone: string;
  amountKES: number;
  paidAt: string; // ISO
  matchedStudentId: string | null;
  status: 'Matched' | 'Unmatched';
  method: 'M-Pesa Paybill' | 'M-Pesa STK Push' | 'Bank Transfer';
}

export interface ExpenseRecord {
  id: string;
  title: string;
  category: 'Kitchen' | 'Transport' | 'Stationery' | 'Maintenance' | 'Utilities' | 'Sports';
  vendor: string;
  amountKES: number;
  date: string; // YYYY-MM-DD
  requestedBy: string;
  status: 'Approved' | 'Pending approval' | 'Rejected';
}

export interface ApprovalItem {
  id: string;
  type: 'Expense' | 'Fee waiver' | 'Stock purchase';
  title: string;
  detail: string;
  amountKES: number;
  requestedBy: string;
  requestedAt: string; // ISO
  status: 'Pending' | 'Approved' | 'Rejected';
  decisionNote?: string;
}

// Teachers
export interface Teacher {
  id: string;
  staffNumber: string;
  name: string;
  roleTitle: string;
  phone: string;
  email: string;
  tscNumber: string;
  subjects: string[];
  assignedClasses: { grade: GradeLevel; stream: StreamName }[];
  attendanceToday: 'Present' | 'Absent' | 'On Leave' | 'Late';
  leaveStatus: 'None' | 'Pending' | 'Approved';
}

export interface TimetableSlot {
  id: string;
  day: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday';
  period: string;
  subject: string;
  teacherId: string;
  grade: GradeLevel;
  stream: StreamName;
  room: string;
}

export interface LeaveRequest {
  id: string;
  teacherId: string;
  teacherName: string;
  type: 'Sick' | 'Personal' | 'Workshop' | 'Compassionate';
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  reason: string;
  status: 'Pending' | 'Approved' | 'Rejected';
}

// Transport
export interface Bus {
  id: string;
  regNumber: string; // KDA 412B
  model: string;
  capacity: number;
  driverName: string;
  driverPhone: string;
  conductorName: string;
  routeId: string;
  insuranceExpiry: string; // YYYY-MM-DD
  inspectionExpiry: string; // YYYY-MM-DD
  status: 'Active' | 'In Workshop';
}

export interface TransportRoute {
  id: string;
  name: string;
  stops: string[];
  morningDeparture: string; // HH:mm EAT
  eveningDeparture: string; // HH:mm EAT
  termFeeKES: number;
  assignedBusId: string;
}

export interface TripLog {
  id: string;
  date: string; // YYYY-MM-DD
  busId: string;
  regNumber: string;
  routeName: string;
  shift: 'Morning' | 'Evening';
  departureTime: string;
  arrivalTime: string;
  studentsCarried: number;
  driverName: string;
  note: string;
}

// Kitchen
export interface MenuDay {
  day: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday';
  breakTea: string;
  lunchMain: string;
  lunchSide: string;
  fruit: string;
}

export interface MealCountLog {
  id: string;
  date: string; // YYYY-MM-DD
  plannedCount: number;
  servedCount: number;
  staffCount: number;
  note: string;
}

export interface KitchenStockItem {
  id: string;
  name: string;
  unit: string;
  quantity: number;
  reorderLevel: number;
  supplierId: string;
  unitCostKES: number;
  lastRestocked: string;
}

export interface Supplier {
  id: string;
  name: string;
  category: string;
  phone: string;
  location: string;
  paymentTerms: string;
}

// Sports
export interface SportsTeam {
  id: string;
  name: string;
  sport: 'Football' | 'Netball' | 'Athletics' | 'Swimming';
  coachName: string;
  ageGroup: string;
  playerCount: number;
  captainName: string;
}

export interface SportsFixture {
  id: string;
  date: string; // YYYY-MM-DD
  teamName: string;
  opponent: string;
  venue: string;
  time: string; // EAT
  status: 'Upcoming' | 'Completed';
  result?: string;
}

export interface SportsEquipment {
  id: string;
  item: string;
  sport: string;
  quantity: number;
  condition: 'Good' | 'Fair' | 'Replace';
}

// Uniform
export interface UniformItem {
  id: string;
  name: string;
  size: string;
  quantity: number;
  reorderLevel: number;
  priceKES: number;
}

export interface UniformIssue {
  id: string;
  date: string; // YYYY-MM-DD
  studentName: string;
  admissionNumber: string;
  itemName: string;
  size: string;
  qty: number;
  totalKES: number;
  paymentStatus: 'Paid' | 'Billed to fee';
}

// Books
export interface TextbookItem {
  id: string;
  title: string;
  subject: string;
  grade: GradeLevel;
  publisher: string;
  totalCopies: number;
  issuedCopies: number;
}

export interface TextbookIssue {
  id: string;
  date: string; // YYYY-MM-DD
  studentName: string;
  admissionNumber: string;
  bookTitle: string;
  grade: GradeLevel;
  status: 'Issued' | 'Returned';
  returnDate?: string;
}

// Library
export interface LibraryBook {
  id: string;
  isbn: string;
  title: string;
  author: string;
  category: 'Fiction' | 'Kiswahili' | 'Science' | 'History' | 'Biography';
  shelf: string;
  totalCopies: number;
  availableCopies: number;
}

export interface LibraryLoan {
  id: string;
  bookId: string;
  bookTitle: string;
  studentName: string;
  admissionNumber: string;
  borrowedDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  returnedDate?: string; // YYYY-MM-DD
  status: 'Borrowed' | 'Overdue' | 'Returned';
}

// Exams
export interface ExamEvent {
  id: string;
  name: string;
  subject: string;
  grade: GradeLevel;
  date: string; // YYYY-MM-DD
  time: string; // EAT
  venue: string;
  status: 'Scheduled' | 'Completed' | 'Marks Missing';
}

export interface ExamMark {
  id: string;
  studentId: string;
  admissionNumber: string;
  studentName: string;
  grade: GradeLevel;
  stream: StreamName;
  term: string;
  subject: string;
  score: number | null; // null = missing mark
}

// Audit
export interface AuditLogEntry {
  id: string;
  timestamp: string; // ISO
  actor: string;
  role: UserRole;
  domain: string;
  action: string;
  detail: string;
}

export interface AlertItem {
  id: string;
  urgency: 'high' | 'medium' | 'low';
  domain: DomainKey;
  title: string;
  detail: string;
  route: string;
}

// ============================================================================
// 2. FORMATTERS & HELPERS (KES, DD/MM/YYYY, Africa/Nairobi)
// ============================================================================

export function formatKES(amount: number): string {
  return `KES ${Math.round(amount).toLocaleString('en-KE')}`;
}

export function formatDateDDMMYYYY(isoDate: string): string {
  if (!isoDate) return '—';
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatTimeEAT(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '—';
  return `${new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d)} EAT`;
}

export function formatDateTimeEAT(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '—';
  const datePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
  return `${datePart} · ${formatTimeEAT(d)}`;
}

export function getTodayISO(): string {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return parts; // YYYY-MM-DD
}

export function addDaysISO(baseISO: string, days: number): string {
  const [y, m, d] = baseISO.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function daysUntil(isoDate: string): number {
  const today = new Date(`${getTodayISO()}T00:00:00Z`).getTime();
  const target = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.round((target - today) / (1000 * 60 * 60 * 24));
}

export function scoreToCBC(score: number | null): CBCLevel | 'Missing' {
  if (score === null) return 'Missing';
  if (score >= 80) return 'Exceeding Expectations';
  if (score >= 65) return 'Meeting Expectations';
  if (score >= 50) return 'Approaching Expectations';
  return 'Below Expectations';
}

export function scoreToCBCShort(score: number | null): string {
  if (score === null) return '—';
  if (score >= 80) return 'EE';
  if (score >= 65) return 'ME';
  if (score >= 50) return 'AE';
  return 'BE';
}

export function scoreTo844(score: number | null): string {
  if (score === null) return 'Missing';
  if (score >= 80) return 'A';
  if (score >= 70) return 'B';
  if (score >= 55) return 'C';
  if (score >= 40) return 'D';
  return 'E';
}

export function toClassRecord(student: Student): ClassRecord {
  // STRICT projection — intentionally strips fees, guardians, health, discipline, marks, UPI, KEMIS.
  return {
    admissionNumber: student.admissionNumber,
    name: student.name,
    grade: student.grade,
    stream: student.stream,
    year: student.year,
    term: student.term,
    status: student.status,
  };
}

// ============================================================================
// 3. ROLE ACCESS CONFIGURATION
// ============================================================================

export const ROLE_ROUTES: Record<UserRole, string[]> = {
  Admin: [
    '/',
    '/audit',
    '/registration',
    '/finance',
    '/teachers',
    '/transport',
    '/students',
    '/kitchen',
    '/sports',
    '/uniform',
    '/books',
    '/library',
    '/exams',
    '/parent',
  ],
  Registrar: ['/registration', '/students'],
  Teacher: ['/registration', '/students', '/exams'],
  Bursar: ['/finance'],
  'Exams officer': ['/exams', '/registration'],
  'Transport officer': ['/transport'],
  'Kitchen manager': ['/kitchen'],
  'Sports master': ['/sports'],
  'Store keeper': ['/uniform', '/books'],
  Librarian: ['/library'],
  Parent: ['/parent'],
};

export const ROLE_HOME: Record<UserRole, string> = {
  Admin: '/',
  Registrar: '/registration',
  Teacher: '/registration',
  Bursar: '/finance',
  'Exams officer': '/exams',
  'Transport officer': '/transport',
  'Kitchen manager': '/kitchen',
  'Sports master': '/sports',
  'Store keeper': '/uniform',
  Librarian: '/library',
  Parent: '/parent',
};

// Demo user name per role
export const ROLE_USER_NAME: Record<UserRole, string> = {
  Admin: 'Beatrice Mwangi (Principal)',
  Registrar: 'Samuel Kiptoo (Registrar)',
  Teacher: 'Mary Akinyi (Teacher)',
  Bursar: 'David Njoroge (Bursar)',
  'Exams officer': 'Caroline Chebet (Exams)',
  'Transport officer': 'Peter Otieno (Transport)',
  'Kitchen manager': 'Agnes Muthoni (Kitchen)',
  'Sports master': 'John Barasa (Sports)',
  'Store keeper': 'Esther Nekesa (Store)',
  Librarian: 'Joseph Waweru (Library)',
  Parent: 'Grace Wanjiku Kamau',
};

// ============================================================================
// 4. DETERMINISTIC SEED DATA (~122 Students + All 10 Domains)
// ============================================================================

const CURRENT_YEAR = 2026;
const CURRENT_TERM = 'Term 3';
const TODAY_ISO = getTodayISO();

const BOY_FIRST = [
  'Brian', 'Kevin', 'Ian', 'Victor', 'Dennis', 'Caleb', 'Daniel', 'Samuel',
  'Emmanuel', 'Collins', 'Trevor', 'Liam', 'Ryan', 'Mark', 'David', 'Peter',
  'James', 'Allan', 'Felix', 'George', 'Alex', 'Noah', 'Isaac', 'Joshua',
  'Baraka', 'Imani', 'Jabari', 'Kipchoge', 'Laban', 'Hassan',
];

const GIRL_FIRST = [
  'Stacy', 'Faith', 'Mercy', 'Grace', 'Joy', 'Hope', 'Sharon', 'Ivy',
  'Winnie', 'Esther', 'Ruth', 'Lydia', 'Naomi', 'Tabitha', 'Diana', 'Carol',
  'Beatrice', 'Amina', 'Fatuma', 'Zawadi', 'Neema', 'Amani', 'Pendo', 'Talia',
  'Zuri', 'Brenda', 'Valerie', 'Cynthia', 'Lucy', 'Joyce',
];

const SURNAMES = [
  'Kamau', 'Wanjiku', 'Ochieng', 'Otieno', 'Mwangi', 'Akinyi', 'Kiprop', 'Chebet',
  'Mutua', 'Njoroge', 'Atieno', 'Maina', 'Cheruiyot', 'Muthoni', 'Barasa', 'Nekesa',
  'Kibet', 'Nyambura', 'Hassan', 'Omolo', 'Achieng', 'Kariuki', 'Waweru', 'Musyoka',
  'Ndungu', 'Ruto', 'Rotich', 'Wekesa', 'Simiyu', 'Abdullahi', 'Korir', 'Wambui',
  'Githinji', 'Onyango', 'Makori', 'Karanja', 'Muriithi', 'Koech', 'Naliaka', 'Wafula',
];

const LOCATIONS = ['Westlands', 'Kilimani', 'Lavington', 'Kileleshwa', 'Karen', 'Syokimau', 'South C', 'Runda'];

// Stream distribution totals 122 students:
// Grade 1: Blue 14/15, Yellow 12/15 (26) -> Auto-assigns to Yellow
// Grade 2: Blue 10/10, Yellow 10/10 (20) -> FULL ("No spots" demo!)
// Grade 3: Blue 11/15, Yellow 10/15 (21)
// Grade 4: Blue 10/15, Yellow 11/15 (21)
// Grade 5: Blue 9/15,  Yellow 9/15  (18)
// Grade 6: Blue 8/12,  Yellow 8/12  (16)
const STREAM_TARGETS: { grade: GradeLevel; stream: StreamName; count: number; capacity: number; room: string }[] = [
  { grade: 1, stream: 'Blue', count: 14, capacity: 15, room: 'Block A · 101' },
  { grade: 1, stream: 'Yellow', count: 12, capacity: 15, room: 'Block A · 102' },
  { grade: 2, stream: 'Blue', count: 10, capacity: 10, room: 'Block A · 201' },
  { grade: 2, stream: 'Yellow', count: 10, capacity: 10, room: 'Block A · 202' },
  { grade: 3, stream: 'Blue', count: 11, capacity: 15, room: 'Block B · 101' },
  { grade: 3, stream: 'Yellow', count: 10, capacity: 15, room: 'Block B · 102' },
  { grade: 4, stream: 'Blue', count: 10, capacity: 15, room: 'Block B · 201' },
  { grade: 4, stream: 'Yellow', count: 11, capacity: 15, room: 'Block B · 202' },
  { grade: 5, stream: 'Blue', count: 9, capacity: 15, room: 'Block C · 101' },
  { grade: 5, stream: 'Yellow', count: 9, capacity: 15, room: 'Block C · 102' },
  { grade: 6, stream: 'Blue', count: 8, capacity: 12, room: 'Block C · 201' },
  { grade: 6, stream: 'Yellow', count: 8, capacity: 12, room: 'Block C · 202' },
];

const GRADE_TERM_FEES: Record<GradeLevel, number> = {
  1: 36000,
  2: 36000,
  3: 39000,
  4: 42000,
  5: 45000,
  6: 48000,
};

function buildSeedState() {
  const teachers: Teacher[] = [
    {
      id: 't1',
      staffNumber: 'MR-ST-001',
      name: 'Mary Akinyi',
      roleTitle: 'Class Teacher · Grade 1 Blue',
      phone: '+254 712 340 101',
      email: 'm.akinyi@mlimaniridge.sc.ke',
      tscNumber: 'TSC-582104',
      subjects: ['Literacy', 'Numeracy', 'Environmental'],
      assignedClasses: [
        { grade: 1, stream: 'Blue' },
        { grade: 2, stream: 'Yellow' },
      ],
      attendanceToday: 'Present',
      leaveStatus: 'None',
    },
    {
      id: 't2',
      staffNumber: 'MR-ST-002',
      name: 'Francis Kariuki',
      roleTitle: 'Class Teacher · Grade 1 Yellow',
      phone: '+254 722 410 102',
      email: 'f.kariuki@mlimaniridge.sc.ke',
      tscNumber: 'TSC-591032',
      subjects: ['Mathematics', 'Kiswahili'],
      assignedClasses: [{ grade: 1, stream: 'Yellow' }],
      attendanceToday: 'Present',
      leaveStatus: 'None',
    },
    {
      id: 't3',
      staffNumber: 'MR-ST-003',
      name: 'Grace Nyambura',
      roleTitle: 'Class Teacher · Grade 2 Blue',
      phone: '+254 711 552 103',
      email: 'g.nyambura@mlimaniridge.sc.ke',
      tscNumber: 'TSC-604218',
      subjects: ['English', 'Creative Arts'],
      assignedClasses: [{ grade: 2, stream: 'Blue' }],
      attendanceToday: 'Present',
      leaveStatus: 'None',
    },
    {
      id: 't4',
      staffNumber: 'MR-ST-004',
      name: 'James Kiprop',
      roleTitle: 'Class Teacher · Grade 3 Blue',
      phone: '+254 720 884 104',
      email: 'j.kiprop@mlimaniridge.sc.ke',
      tscNumber: 'TSC-611890',
      subjects: ['Mathematics', 'Science & Tech'],
      assignedClasses: [
        { grade: 3, stream: 'Blue' },
        { grade: 3, stream: 'Yellow' },
      ],
      attendanceToday: 'Late',
      leaveStatus: 'None',
    },
    {
      id: 't5',
      staffNumber: 'MR-ST-005',
      name: 'Lydia Wambui',
      roleTitle: 'Class Teacher · Grade 4 Blue',
      phone: '+254 713 209 105',
      email: 'l.wambui@mlimaniridge.sc.ke',
      tscNumber: 'TSC-622415',
      subjects: ['English', 'Social Studies'],
      assignedClasses: [{ grade: 4, stream: 'Blue' }],
      attendanceToday: 'Present',
      leaveStatus: 'None',
    },
    {
      id: 't6',
      staffNumber: 'MR-ST-006',
      name: 'Daniel Omolo',
      roleTitle: 'Class Teacher · Grade 4 Yellow',
      phone: '+254 726 731 106',
      email: 'd.omolo@mlimaniridge.sc.ke',
      tscNumber: 'TSC-630117',
      subjects: ['Science & Tech', 'Agriculture'],
      assignedClasses: [{ grade: 4, stream: 'Yellow' }],
      attendanceToday: 'Present',
      leaveStatus: 'None',
    },
    {
      id: 't7',
      staffNumber: 'MR-ST-007',
      name: 'Salma Abdullahi',
      roleTitle: 'Class Teacher · Grade 5 Blue',
      phone: '+254 715 903 107',
      email: 's.abdullahi@mlimaniridge.sc.ke',
      tscNumber: 'TSC-638501',
      subjects: ['Kiswahili', 'CRE/IRE'],
      assignedClasses: [
        { grade: 5, stream: 'Blue' },
        { grade: 5, stream: 'Yellow' },
      ],
      attendanceToday: 'On Leave',
      leaveStatus: 'Approved',
    },
    {
      id: 't8',
      staffNumber: 'MR-ST-008',
      name: 'Charles Mutua',
      roleTitle: 'Class Teacher · Grade 6 Blue',
      phone: '+254 723 118 108',
      email: 'c.mutua@mlimaniridge.sc.ke',
      tscNumber: 'TSC-579004',
      subjects: ['Mathematics', 'Pre-Technical'],
      assignedClasses: [
        { grade: 6, stream: 'Blue' },
        { grade: 6, stream: 'Yellow' },
      ],
      attendanceToday: 'Present',
      leaveStatus: 'Pending',
    },
    {
      id: 't9',
      staffNumber: 'MR-ST-009',
      name: 'Faith Cheruiyot',
      roleTitle: 'Music & Creative Arts',
      phone: '+254 714 602 109',
      email: 'f.cheruiyot@mlimaniridge.sc.ke',
      tscNumber: 'TSC-645221',
      subjects: ['Music', 'Creative Arts'],
      assignedClasses: [{ grade: 3, stream: 'Yellow' }],
      attendanceToday: 'Present',
      leaveStatus: 'None',
    },
    {
      id: 't10',
      staffNumber: 'MR-ST-010',
      name: 'Patrick Wafula',
      roleTitle: 'PHE & Games Coordinator',
      phone: '+254 728 441 110',
      email: 'p.wafula@mlimaniridge.sc.ke',
      tscNumber: 'TSC-651880',
      subjects: ['Physical Education', 'Sports'],
      assignedClasses: [{ grade: 5, stream: 'Yellow' }],
      attendanceToday: 'Present',
      leaveStatus: 'None',
    },
  ];

  const teacherIdsForStream = ['t1', 't2', 't3', 't1', 't4', 't9', 't5', 't6', 't7', 't10', 't8', 't8'];
  const streams: StreamConfig[] = STREAM_TARGETS.map((s, idx) => ({
    id: `g${s.grade}-${s.stream.toLowerCase()}`,
    grade: s.grade,
    stream: s.stream,
    capacity: s.capacity,
    classTeacherId: teacherIdsForStream[idx],
    room: s.room,
  }));

  // Transport routes & buses
  const routes: TransportRoute[] = [
    {
      id: 'rt1',
      name: 'Westlands – Parklands',
      stops: ['Sarit Centre', 'Mpaka Rd', 'Aga Khan High', 'School Gate'],
      morningDeparture: '06:40',
      eveningDeparture: '15:50',
      termFeeKES: 12000,
      assignedBusId: 'bus1',
    },
    {
      id: 'rt2',
      name: 'Kilimani – Kileleshwa',
      stops: ['Yaya Centre', 'Argwings Kodhek', 'Oloitoktok Rd', 'School Gate'],
      morningDeparture: '06:50',
      eveningDeparture: '15:55',
      termFeeKES: 10500,
      assignedBusId: 'bus2',
    },
    {
      id: 'rt3',
      name: 'Karen – Langata',
      stops: ['The Hub', 'Hardy Stage', 'Bomas', 'School Gate'],
      morningDeparture: '06:30',
      eveningDeparture: '15:45',
      termFeeKES: 14000,
      assignedBusId: 'bus3',
    },
    {
      id: 'rt4',
      name: 'Syokimau – Mombasa Rd',
      stops: ['Gateway Mall', 'Cabanas', 'South C', 'School Gate'],
      morningDeparture: '06:20',
      eveningDeparture: '15:40',
      termFeeKES: 15000,
      assignedBusId: 'bus4',
    },
  ];

  const buses: Bus[] = [
    {
      id: 'bus1',
      regNumber: 'KDA 412B',
      model: 'Isuzu NQR 33-Seater',
      capacity: 33,
      driverName: 'Josephat Maina',
      driverPhone: '+254 722 301 440',
      conductorName: 'Simon Ochieng',
      routeId: 'rt1',
      insuranceExpiry: addDaysISO(TODAY_ISO, 12), // Expiring soon -> HIGH alert
      inspectionExpiry: addDaysISO(TODAY_ISO, 95),
      status: 'Active',
    },
    {
      id: 'bus2',
      regNumber: 'KDB 889M',
      model: 'Isuzu NQR 33-Seater',
      capacity: 33,
      driverName: 'Benson Rotich',
      driverPhone: '+254 711 882 119',
      conductorName: 'Moses Wekesa',
      routeId: 'rt2',
      insuranceExpiry: addDaysISO(TODAY_ISO, 148),
      inspectionExpiry: addDaysISO(TODAY_ISO, 21), // Expiring soon -> MEDIUM alert
      status: 'Active',
    },
    {
      id: 'bus3',
      regNumber: 'KCY 215G',
      model: 'Toyota Coaster 29-Seater',
      capacity: 29,
      driverName: 'Michael Ndungu',
      driverPhone: '+254 724 511 088',
      conductorName: 'Dennis Makori',
      routeId: 'rt3',
      insuranceExpiry: addDaysISO(TODAY_ISO, 210),
      inspectionExpiry: addDaysISO(TODAY_ISO, 160),
      status: 'Active',
    },
    {
      id: 'bus4',
      regNumber: 'KDD 504P',
      model: 'Isuzu FRR 45-Seater',
      capacity: 45,
      driverName: 'Samuel Ruto',
      driverPhone: '+254 729 664 312',
      conductorName: 'Peter Onyango',
      routeId: 'rt4',
      insuranceExpiry: addDaysISO(TODAY_ISO, 5), // Critical expiry -> HIGH alert
      inspectionExpiry: addDaysISO(TODAY_ISO, 110),
      status: 'Active',
    },
  ];

  // Demo parent linked to 2 specific children
  const guardians: Guardian[] = [
    {
      id: 'g-demo',
      name: 'Grace Wanjiku Kamau',
      relationship: 'Mother',
      phone: '+254 722 456 789',
      email: 'grace.kamau@gmail.com',
      location: 'Kilimani',
      studentIds: [],
    },
  ];

  const students: Student[] = [];
  let seq = 1;

  for (const cfg of STREAM_TARGETS) {
    for (let i = 0; i < cfg.count; i++) {
      const admNum = `MR-2026-${String(seq).padStart(3, '0')}`;
      const isDemoChild1 = seq === 1; // Brian Kamau, Grade 1 Blue
      const isDemoChild2 = seq === 77; // Stacy Wanjiku, Grade 4 Yellow

      const gender: 'M' | 'F' = isDemoChild1
        ? 'M'
        : isDemoChild2
          ? 'F'
          : seq % 2 === 0
            ? 'F'
            : 'M';

      const firstName = isDemoChild1
        ? 'Brian'
        : isDemoChild2
          ? 'Stacy'
          : gender === 'M'
            ? BOY_FIRST[seq % BOY_FIRST.length]
            : GIRL_FIRST[(seq * 3) % GIRL_FIRST.length];

      const lastName = isDemoChild1
        ? 'Kamau'
        : isDemoChild2
          ? 'Wanjiku'
          : SURNAMES[(seq * 7) % SURNAMES.length];

      const name = `${firstName} ${lastName}`;

      let guardianId = 'g-demo';
      if (!isDemoChild1 && !isDemoChild2) {
        const gIdx = seq;
        guardianId = `g-${gIdx}`;
        const parentFirst = gIdx % 2 === 0 ? GIRL_FIRST[(gIdx * 5) % GIRL_FIRST.length] : BOY_FIRST[(gIdx * 5) % BOY_FIRST.length];
        guardians.push({
          id: guardianId,
          name: `${parentFirst} ${lastName}`,
          relationship: gIdx % 2 === 0 ? 'Mother' : 'Father',
          phone: `+254 7${String(10 + (gIdx % 19))} ${String(100 + ((gIdx * 37) % 899))} ${String(100 + ((gIdx * 53) % 899))}`,
          email: `${parentFirst.toLowerCase()}.${lastName.toLowerCase()}${gIdx}@example.co.ke`,
          location: LOCATIONS[gIdx % LOCATIONS.length],
          studentIds: [`stu-${seq}`],
        });
      } else {
        guardians[0].studentIds.push(`stu-${seq}`);
      }

      const routeId = isDemoChild1 || isDemoChild2
        ? 'rt2'
        : seq % 3 === 0
          ? null
          : routes[seq % routes.length].id;

      const baseTermFee = GRADE_TERM_FEES[cfg.grade];
      const transportFee = routeId ? routes.find((r) => r.id === routeId)!.termFeeKES : 0;
      const totalFee = baseTermFee + transportFee;

      // Realistic payment spread with a few high arrears (> 25,000) for alerts
      let paid = totalFee;
      if (isDemoChild1) {
        paid = totalFee - 8500;
      } else if (isDemoChild2) {
        paid = totalFee;
      } else if (seq % 13 === 0) {
        paid = Math.round(totalFee * 0.25); // High arrears
      } else if (seq % 5 === 0) {
        paid = Math.round(totalFee * 0.6); // Partial
      } else if (seq % 9 === 0) {
        paid = Math.round(totalFee * 0.45);
      }

      const balance = Math.max(0, totalFee - paid);

      // KEMIS status spread
      let kemisStatus: KemisStatus = 'Registered';
      let upi = `KE-${2020 + (6 - cfg.grade)}-${String(410000 + seq * 17)}`;
      let dateReg = '2026-01-18';
      let kemisNote = 'Verified against birth certificate.';
      if (seq % 11 === 0) {
        kemisStatus = 'Not registered';
        upi = '';
        dateReg = '';
        kemisNote = 'Awaiting parent birth certificate copy.';
      } else if (seq % 17 === 0) {
        kemisStatus = 'Needs fixing';
        dateReg = '2026-02-04';
        kemisNote = 'Surname spelling mismatch on NEMIS/KEMIS portal.';
      }

      const status: StudentStatus =
        seq === 34 ? 'Transferred out' : seq === 91 ? 'Withdrawn' : 'Active';

      students.push({
        id: `stu-${seq}`,
        admissionNumber: admNum,
        name,
        gender,
        grade: cfg.grade,
        stream: cfg.stream,
        year: CURRENT_YEAR,
        term: CURRENT_TERM,
        status,
        dateAdmitted: `2026-01-${String(5 + (seq % 15)).padStart(2, '0')}`,
        passedInterview: true,
        guardianId,
        transportRouteId: routeId,
        boardingStatus: 'Lunch Program',
        healthNote: seq % 14 === 0 ? 'Mild asthma — inhaler in office' : 'No known conditions',
        disciplineNote: 'Good standing',
        feeBalanceKES: balance,
        termFeeKES: totalFee,
        feePaidKES: paid,
        kemis: {
          admissionNumber: admNum,
          upi,
          status: kemisStatus,
          dateRegistered: dateReg,
          note: kemisNote,
        },
      });

      seq++;
    }
  }

  // Fee structures
  const feeStructures: FeeStructure[] = ([1, 2, 3, 4, 5, 6] as GradeLevel[]).map((g) => ({
    id: `fs-${g}`,
    grade: g,
    term: `${CURRENT_TERM} ${CURRENT_YEAR}`,
    tuitionKES: 24000 + g * 2000,
    mealsKES: 6500,
    activityKES: 2500 + (g > 3 ? 1000 : 0),
    booksLevyKES: 1000 + g * 1000,
    transportKES: 10500,
  }));

  // Invoices (first 40 students + demo children)
  const invoices: FeeInvoice[] = students
    .filter((s, idx) => idx < 30 || s.guardianId === 'g-demo' || s.feeBalanceKES > 20000)
    .map((s, idx) => ({
      id: `inv-${s.id}`,
      invoiceNumber: `INV-26-${String(1001 + idx)}`,
      studentId: s.id,
      admissionNumber: s.admissionNumber,
      studentName: s.name,
      grade: s.grade,
      term: `${CURRENT_TERM} ${CURRENT_YEAR}`,
      totalKES: s.termFeeKES,
      paidKES: s.feePaidKES,
      dueDate: addDaysISO(TODAY_ISO, s.feeBalanceKES > 15000 ? -10 : 18),
      status: s.feeBalanceKES === 0 ? 'Paid' : s.feeBalanceKES > 15000 ? 'Overdue' : 'Partial',
    }));

  // M-Pesa Paybill Payments (with unmatched queue!)
  const payments: MpesaPayment[] = [
    {
      id: 'pay-1',
      receiptCode: 'UKL8492A1B',
      paybill: '408210',
      accountNumber: 'MR-2026-001',
      payerName: 'GRACE KAMAU',
      payerPhone: '+254 722 456 789',
      amountKES: 38000,
      paidAt: `${addDaysISO(TODAY_ISO, -5)}T08:42:00+03:00`,
      matchedStudentId: 'stu-1',
      status: 'Matched',
      method: 'M-Pesa Paybill',
    },
    {
      id: 'pay-2',
      receiptCode: 'UKM3104C9D',
      paybill: '408210',
      accountNumber: 'MR-2026-077',
      payerName: 'GRACE KAMAU',
      payerPhone: '+254 722 456 789',
      amountKES: 52500,
      paidAt: `${addDaysISO(TODAY_ISO, -3)}T11:15:00+03:00`,
      matchedStudentId: 'stu-77',
      status: 'Matched',
      method: 'M-Pesa Paybill',
    },
    {
      id: 'pay-3',
      receiptCode: 'UKN7721E5F',
      paybill: '408210',
      accountNumber: 'BRIAN G2', // Mistyped account number -> UNMATCHED
      payerName: 'JOHN KARIUKI',
      payerPhone: '+254 714 221 903',
      amountKES: 18500,
      paidAt: `${addDaysISO(TODAY_ISO, -1)}T14:22:00+03:00`,
      matchedStudentId: null,
      status: 'Unmatched',
      method: 'M-Pesa Paybill',
    },
    {
      id: 'pay-4',
      receiptCode: 'UKP1198G2H',
      paybill: '408210',
      accountNumber: '2026-44', // Incomplete -> UNMATCHED
      payerName: 'MERCY OCHIENG',
      payerPhone: '+254 721 670 331',
      amountKES: 22000,
      paidAt: `${TODAY_ISO}T07:54:00+03:00`,
      matchedStudentId: null,
      status: 'Unmatched',
      method: 'M-Pesa Paybill',
    },
    {
      id: 'pay-5',
      receiptCode: 'UKP5509J8K',
      paybill: '408210',
      accountNumber: 'MR-2026-014',
      payerName: 'PETER NJOROGE',
      payerPhone: '+254 726 112 409',
      amountKES: 48000,
      paidAt: `${TODAY_ISO}T09:10:00+03:00`,
      matchedStudentId: 'stu-14',
      status: 'Matched',
      method: 'M-Pesa STK Push',
    },
    {
      id: 'pay-6',
      receiptCode: 'UKQ9021L4M',
      paybill: '408210',
      accountNumber: 'FEES TERM 3',
      payerName: 'ALI HASSAN',
      payerPhone: '+254 720 448 772',
      amountKES: 15000,
      paidAt: `${TODAY_ISO}T09:48:00+03:00`,
      matchedStudentId: null,
      status: 'Unmatched',
      method: 'M-Pesa Paybill',
    },
  ];

  // Expenses
  const expenses: ExpenseRecord[] = [
    {
      id: 'exp-1',
      title: 'Weekly fresh produce & cereals',
      category: 'Kitchen',
      vendor: 'Wakulima Fresh Suppliers',
      amountKES: 42000,
      date: addDaysISO(TODAY_ISO, -2),
      requestedBy: 'Agnes Muthoni',
      status: 'Approved',
    },
    {
      id: 'exp-2',
      title: 'Bus KDA 412B brake service & tyres',
      category: 'Transport',
      vendor: 'Nairobi Auto Garage Ltd',
      amountKES: 68500,
      date: TODAY_ISO,
      requestedBy: 'Peter Otieno',
      status: 'Pending approval',
    },
    {
      id: 'exp-3',
      title: 'Term 3 CBC revision papers printing',
      category: 'Stationery',
      vendor: 'Savannah Print Press',
      amountKES: 54000,
      date: TODAY_ISO,
      requestedBy: 'Caroline Chebet',
      status: 'Pending approval',
    },
    {
      id: 'exp-4',
      title: 'Borehole pump electricity token',
      category: 'Utilities',
      vendor: 'Kenya Power',
      amountKES: 19500,
      date: addDaysISO(TODAY_ISO, -4),
      requestedBy: 'David Njoroge',
      status: 'Approved',
    },
  ];

  // Approvals queue
  const approvals: ApprovalItem[] = [
    {
      id: 'apr-1',
      type: 'Expense',
      title: 'Bus KDA 412B brake service & tyres',
      detail: 'Over KES 50,000 limit · Nairobi Auto Garage Ltd',
      amountKES: 68500,
      requestedBy: 'Peter Otieno',
      requestedAt: `${TODAY_ISO}T08:15:00+03:00`,
      status: 'Pending',
    },
    {
      id: 'apr-2',
      type: 'Fee waiver',
      title: 'Sibling discount waiver (10%) · MR-2026-042',
      detail: 'Third child enrolled in school · Grade 3 Blue',
      amountKES: 3900,
      requestedBy: 'David Njoroge',
      requestedAt: `${addDaysISO(TODAY_ISO, -1)}T15:40:00+03:00`,
      status: 'Pending',
    },
    {
      id: 'apr-3',
      type: 'Stock purchase',
      title: 'Restock Grade 1–4 sweaters (Sizes 24–28)',
      detail: '120 pieces from Rift Valley Knitwear',
      amountKES: 96000,
      requestedBy: 'Esther Nekesa',
      requestedAt: `${TODAY_ISO}T09:02:00+03:00`,
      status: 'Pending',
    },
    {
      id: 'apr-4',
      type: 'Expense',
      title: 'Term 3 CBC revision papers printing',
      detail: 'Over KES 50,000 limit · Savannah Print Press',
      amountKES: 54000,
      requestedBy: 'Caroline Chebet',
      requestedAt: `${TODAY_ISO}T09:20:00+03:00`,
      status: 'Pending',
    },
  ];

  // Timetable
  const timetable: TimetableSlot[] = [
    { id: 'tt-1', day: 'Monday', period: '08:00 – 08:40', subject: 'Mathematics', teacherId: 't1', grade: 1, stream: 'Blue', room: 'A101' },
    { id: 'tt-2', day: 'Monday', period: '08:40 – 09:20', subject: 'English Literacy', teacherId: 't1', grade: 1, stream: 'Blue', room: 'A101' },
    { id: 'tt-3', day: 'Monday', period: '09:40 – 10:20', subject: 'Kiswahili', teacherId: 't2', grade: 1, stream: 'Yellow', room: 'A102' },
    { id: 'tt-4', day: 'Tuesday', period: '08:00 – 08:40', subject: 'Science & Tech', teacherId: 't4', grade: 3, stream: 'Blue', room: 'B101' },
    { id: 'tt-5', day: 'Tuesday', period: '10:20 – 11:00', subject: 'Social Studies', teacherId: 't5', grade: 4, stream: 'Blue', room: 'B201' },
    { id: 'tt-6', day: 'Wednesday', period: '08:00 – 08:40', subject: 'Agriculture', teacherId: 't6', grade: 4, stream: 'Yellow', room: 'B202' },
    { id: 'tt-7', day: 'Thursday', period: '09:40 – 10:20', subject: 'Pre-Technical', teacherId: 't8', grade: 6, stream: 'Blue', room: 'C201' },
    { id: 'tt-8', day: 'Friday', period: '14:00 – 15:00', subject: 'PHE & Games', teacherId: 't10', grade: 5, stream: 'Yellow', room: 'Field A' },
  ];

  const leaveRequests: LeaveRequest[] = [
    {
      id: 'lv-1',
      teacherId: 't7',
      teacherName: 'Salma Abdullahi',
      type: 'Sick',
      startDate: addDaysISO(TODAY_ISO, -1),
      endDate: addDaysISO(TODAY_ISO, 2),
      reason: 'Flu recovery — medical note submitted.',
      status: 'Approved',
    },
    {
      id: 'lv-2',
      teacherId: 't8',
      teacherName: 'Charles Mutua',
      type: 'Workshop',
      startDate: addDaysISO(TODAY_ISO, 4),
      endDate: addDaysISO(TODAY_ISO, 5),
      reason: 'County CBC Grade 6 assessment briefing.',
      status: 'Pending',
    },
  ];

  // Trip logs
  const tripLogs: TripLog[] = [
    {
      id: 'tr-1',
      date: TODAY_ISO,
      busId: 'bus1',
      regNumber: 'KDA 412B',
      routeName: 'Westlands – Parklands',
      shift: 'Morning',
      departureTime: '06:42',
      arrivalTime: '07:31',
      studentsCarried: 28,
      driverName: 'Josephat Maina',
      note: 'Light traffic along Museum Hill.',
    },
    {
      id: 'tr-2',
      date: TODAY_ISO,
      busId: 'bus2',
      regNumber: 'KDB 889M',
      routeName: 'Kilimani – Kileleshwa',
      shift: 'Morning',
      departureTime: '06:50',
      arrivalTime: '07:28',
      studentsCarried: 30,
      driverName: 'Benson Rotich',
      note: 'All stops completed on time.',
    },
    {
      id: 'tr-3',
      date: addDaysISO(TODAY_ISO, -1),
      busId: 'bus3',
      regNumber: 'KCY 215G',
      routeName: 'Karen – Langata',
      shift: 'Evening',
      departureTime: '15:46',
      arrivalTime: '16:52',
      studentsCarried: 24,
      driverName: 'Michael Ndungu',
      note: 'Brief rain near Bomas.',
    },
  ];

  // SMS Log
  const smsLogs: SmsMessage[] = [
    {
      id: 'sms-1',
      recipientName: 'Grace Wanjiku Kamau',
      phone: '+254 722 456 789',
      message: 'Mlimani Ridge: Reminder of KES 8,500 Term 3 balance for Brian Kamau (MR-2026-001). Paybill 408210.',
      category: 'Fees',
      sentAt: `${addDaysISO(TODAY_ISO, -2)}T10:15:00+03:00`,
      sentBy: 'David Njoroge',
      status: 'Delivered',
    },
    {
      id: 'sms-2',
      recipientName: 'All Transport Parents',
      phone: 'Broadcast (82)',
      message: 'Bus KDD 504P on Syokimau route running 10 mins behind due to roadworks near Cabanas.',
      category: 'Transport',
      sentAt: `${addDaysISO(TODAY_ISO, -1)}T07:05:00+03:00`,
      sentBy: 'Peter Otieno',
      status: 'Delivered',
    },
  ];

  // Notices (bilingual EN/SW for Parent Portal)
  const notices: SchoolNotice[] = [
    {
      id: 'nt-1',
      titleEn: 'Term 3 Closing Day & Academic Clinic',
      titleSw: 'Siku ya Kufunga Muhula wa 3 na Kikao cha Wazazi',
      bodyEn: 'Term 3 closes on Friday next week at 12:30 EAT. Parents are invited to pick up report cards between 09:00 and 12:00 EAT.',
      bodySw: 'Muhula wa 3 utafungwa Ijumaa ijayo saa 6:30 mchana. Wazazi mnakaribishwa kuchukua ripoti za matokeo kuanzia saa 3:00 asubuhi.',
      date: TODAY_ISO,
      audience: 'All Parents',
    },
    {
      id: 'nt-2',
      titleEn: 'Inter-School Athletics Day',
      titleSw: 'Siku ya Michezo ya Shule Jirani',
      bodyEn: 'Grades 4–6 athletics team travels to Brookside Grounds on Saturday. Pupils should wear full navy tracksuit by 07:30 EAT.',
      bodySw: 'Timu ya riadha ya Darasa la 4–6 itasafiri uwanja wa Brookside Jumamosi. Wanafunzi wavae mavazi ya michezo kufikia saa 1:30 asubuhi.',
      date: addDaysISO(TODAY_ISO, -2),
      audience: 'Upper Primary',
    },
    {
      id: 'nt-3',
      titleEn: 'Morning Bus Pick-up Reminder',
      titleSw: 'Ukumbusho wa Muda wa Basi la Asubuhi',
      bodyEn: 'Please ensure pupils are at their designated stop 5 minutes before scheduled departure.',
      bodySw: 'Tafadhali hakikisha wanafunzi wako kituoni dakika 5 kabla ya muda wa basi kuondoka.',
      date: addDaysISO(TODAY_ISO, -4),
      audience: 'Transport',
    },
  ];

  // Kitchen
  const weeklyMenu: MenuDay[] = [
    { day: 'Monday', breakTea: 'Millet porridge & boiled egg', lunchMain: 'Githeri with beef', lunchSide: 'Sukuma wiki', fruit: 'Banana' },
    { day: 'Tuesday', breakTea: 'Tea & mandazi', lunchMain: 'Ugali', lunchSide: 'Beef stew & cabbage', fruit: 'Orange' },
    { day: 'Wednesday', breakTea: 'Oats porridge & sweet potato', lunchMain: 'Rice & ndengu (green grams)', lunchSide: 'Steamed spinach', fruit: 'Watermelon' },
    { day: 'Thursday', breakTea: 'Tea & wholemeal bread', lunchMain: 'Chapati & yellow beans', lunchSide: 'Kachumbari', fruit: 'Apple' },
    { day: 'Friday', breakTea: 'Millet porridge & banana', lunchMain: 'Vegetable pilau', lunchSide: 'Beef curry & carrots', fruit: 'Pineapple' },
  ];

  const mealCounts: MealCountLog[] = [
    { id: 'mc-1', date: TODAY_ISO, plannedCount: 122, servedCount: 118, staffCount: 18, note: '4 pupils absent across Grades 1–6.' },
    { id: 'mc-2', date: addDaysISO(TODAY_ISO, -1), plannedCount: 122, servedCount: 120, staffCount: 19, note: 'Normal service.' },
    { id: 'mc-3', date: addDaysISO(TODAY_ISO, -2), plannedCount: 122, servedCount: 119, staffCount: 18, note: 'Early lunch for Grade 5 trip.' },
  ];

  const suppliers: Supplier[] = [
    { id: 'sup-1', name: 'Wakulima Fresh Suppliers', category: 'Vegetables & Fruits', phone: '+254 722 890 112', location: 'Muthurwa / Parklands', paymentTerms: 'Net 7 days' },
    { id: 'sup-2', name: 'Rift Valley Millers', category: 'Maize, Rice & Beans', phone: '+254 711 450 223', location: 'Industrial Area', paymentTerms: 'Net 14 days' },
    { id: 'sup-3', name: 'Kajiado Quality Meats', category: 'Beef & Eggs', phone: '+254 725 339 811', location: 'Kasarani', paymentTerms: 'Cash on delivery' },
  ];

  const kitchenStock: KitchenStockItem[] = [
    { id: 'ks-1', name: 'Maize flour (Pembe)', unit: '2kg packets', quantity: 14, reorderLevel: 25, supplierId: 'sup-2', unitCostKES: 195, lastRestocked: addDaysISO(TODAY_ISO, -6) },
    { id: 'ks-2', name: 'Pishori rice', unit: 'kg', quantity: 42, reorderLevel: 20, supplierId: 'sup-2', unitCostKES: 240, lastRestocked: addDaysISO(TODAY_ISO, -4) },
    { id: 'ks-3', name: 'Cooking oil', unit: 'litres', quantity: 8, reorderLevel: 15, supplierId: 'sup-2', unitCostKES: 310, lastRestocked: addDaysISO(TODAY_ISO, -9) },
    { id: 'ks-4', name: 'Yellow beans', unit: 'kg', quantity: 36, reorderLevel: 20, supplierId: 'sup-2', unitCostKES: 180, lastRestocked: addDaysISO(TODAY_ISO, -5) },
    { id: 'ks-5', name: 'Sukuma wiki', unit: 'bunches', quantity: 50, reorderLevel: 30, supplierId: 'sup-1', unitCostKES: 25, lastRestocked: TODAY_ISO },
    { id: 'ks-6', name: 'Sugar (brown)', unit: 'kg', quantity: 6, reorderLevel: 12, supplierId: 'sup-2', unitCostKES: 165, lastRestocked: addDaysISO(TODAY_ISO, -10) },
  ];

  // Sports
  const sportsTeams: SportsTeam[] = [
    { id: 'sp-1', name: 'Mlimani Lions U12', sport: 'Football', coachName: 'Patrick Wafula', ageGroup: 'Grades 4–6 (Boys)', playerCount: 18, captainName: 'Trevor Kiprop' },
    { id: 'sp-2', name: 'Ridge Queens', sport: 'Netball', coachName: 'Faith Cheruiyot', ageGroup: 'Grades 4–6 (Girls)', playerCount: 14, captainName: 'Stacy Wanjiku' },
    { id: 'sp-3', name: 'Track & Field Squad', sport: 'Athletics', coachName: 'Patrick Wafula', ageGroup: 'Grades 3–6 (Mixed)', playerCount: 22, captainName: 'Ian Ochieng' },
    { id: 'sp-4', name: 'Blue Fins', sport: 'Swimming', coachName: 'Charles Mutua', ageGroup: 'Grades 1–6 (Mixed)', playerCount: 16, captainName: 'Zuri Hassan' },
  ];

  const sportsFixtures: SportsFixture[] = [
    { id: 'fx-1', date: addDaysISO(TODAY_ISO, 3), teamName: 'Mlimani Lions U12', opponent: 'Makini Junior', venue: 'Mlimani Field A', time: '14:30 EAT', status: 'Upcoming' },
    { id: 'fx-2', date: addDaysISO(TODAY_ISO, 5), teamName: 'Track & Field Squad', opponent: 'Brookside Invitational', venue: 'Brookside Grounds', time: '08:30 EAT', status: 'Upcoming' },
    { id: 'fx-3', date: addDaysISO(TODAY_ISO, -6), teamName: 'Ridge Queens', opponent: 'Rusinga Academy', venue: 'Rusinga Court', time: '15:00 EAT', status: 'Completed', result: 'Won 14 – 10' },
    { id: 'fx-4', date: addDaysISO(TODAY_ISO, -9), teamName: 'Mlimani Lions U12', opponent: 'Braeburn Kids', venue: 'Mlimani Field A', time: '14:30 EAT', status: 'Completed', result: 'Drew 2 – 2' },
  ];

  const sportsEquipment: SportsEquipment[] = [
    { id: 'eq-1', item: 'Footballs (Size 4)', sport: 'Football', quantity: 12, condition: 'Good' },
    { id: 'eq-2', item: 'Netball balls', sport: 'Netball', quantity: 6, condition: 'Good' },
    { id: 'eq-3', item: 'Relay batons (set)', sport: 'Athletics', quantity: 8, condition: 'Fair' },
    { id: 'eq-4', item: 'Training bibs (Yellow/Blue)', sport: 'Football', quantity: 24, condition: 'Good' },
    { id: 'eq-5', item: 'Starting blocks', sport: 'Athletics', quantity: 2, condition: 'Replace' },
  ];

  // Uniform
  const uniformItems: UniformItem[] = [
    { id: 'u-1', name: 'Navy Pullover Sweater', size: '26', quantity: 3, reorderLevel: 10, priceKES: 1450 },
    { id: 'u-2', name: 'Navy Pullover Sweater', size: '28', quantity: 4, reorderLevel: 10, priceKES: 1550 },
    { id: 'u-3', name: 'Navy Pullover Sweater', size: '30', quantity: 18, reorderLevel: 10, priceKES: 1650 },
    { id: 'u-4', name: 'White Shirt (Short Sleeve)', size: '24', quantity: 22, reorderLevel: 12, priceKES: 850 },
    { id: 'u-5', name: 'White Shirt (Short Sleeve)', size: '28', quantity: 5, reorderLevel: 12, priceKES: 950 },
    { id: 'u-6', name: 'Grey Shorts', size: '26', quantity: 16, reorderLevel: 8, priceKES: 1100 },
    { id: 'u-7', name: 'Pleated Navy Skirt', size: '26', quantity: 12, reorderLevel: 8, priceKES: 1250 },
    { id: 'u-8', name: 'Sports Tracksuit', size: 'M', quantity: 2, reorderLevel: 8, priceKES: 2400 },
    { id: 'u-9', name: 'School Tie (Striped)', size: 'One size', quantity: 34, reorderLevel: 15, priceKES: 350 },
  ];

  const uniformIssues: UniformIssue[] = [
    { id: 'ui-1', date: TODAY_ISO, studentName: 'Brian Kamau', admissionNumber: 'MR-2026-001', itemName: 'Navy Pullover Sweater', size: '26', qty: 1, totalKES: 1450, paymentStatus: 'Paid' },
    { id: 'ui-2', date: addDaysISO(TODAY_ISO, -1), studentName: 'Faith Ochieng', admissionNumber: 'MR-2026-012', itemName: 'Sports Tracksuit', size: 'M', qty: 1, totalKES: 2400, paymentStatus: 'Billed to fee' },
  ];

  // Books (Textbooks)
  const textbooks: TextbookItem[] = [
    { id: 'bk-1', title: 'KLB Visionary Mathematics Grade 1', subject: 'Mathematics', grade: 1, publisher: 'KLB', totalCopies: 32, issuedCopies: 26 },
    { id: 'bk-2', title: 'Longhorn Kiswahili Dadisi Gredi 2', subject: 'Kiswahili', grade: 2, publisher: 'Longhorn', totalCopies: 24, issuedCopies: 20 },
    { id: 'bk-3', title: 'Oxford New Progressive English G3', subject: 'English', grade: 3, publisher: 'Oxford EA', totalCopies: 25, issuedCopies: 21 },
    { id: 'bk-4', title: 'Moran Science & Technology Grade 4', subject: 'Science & Tech', grade: 4, publisher: 'Moran', totalCopies: 26, issuedCopies: 21 },
    { id: 'bk-5', title: 'KLB Social Studies Grade 5', subject: 'Social Studies', grade: 5, publisher: 'KLB', totalCopies: 22, issuedCopies: 18 },
    { id: 'bk-6', title: 'Oxford Agriculture Grade 6', subject: 'Agriculture', grade: 6, publisher: 'Oxford EA', totalCopies: 20, issuedCopies: 16 },
  ];

  const textbookIssues: TextbookIssue[] = [
    { id: 'tbi-1', date: addDaysISO(TODAY_ISO, -20), studentName: 'Brian Kamau', admissionNumber: 'MR-2026-001', bookTitle: 'KLB Visionary Mathematics Grade 1', grade: 1, status: 'Issued' },
    { id: 'tbi-2', date: addDaysISO(TODAY_ISO, -18), studentName: 'Stacy Wanjiku', admissionNumber: 'MR-2026-077', bookTitle: 'Moran Science & Technology Grade 4', grade: 4, status: 'Issued' },
    { id: 'tbi-3', date: addDaysISO(TODAY_ISO, -40), studentName: 'Kevin Mutua', admissionNumber: 'MR-2026-034', bookTitle: 'Longhorn Kiswahili Dadisi Gredi 2', grade: 2, status: 'Returned', returnDate: addDaysISO(TODAY_ISO, -5) },
  ];

  // Library
  const libraryBooks: LibraryBook[] = [
    { id: 'lib-1', isbn: '978-9966-25-110-1', title: 'The River and the Source (Junior Ed.)', author: 'Margaret Ogola', category: 'Fiction', shelf: 'F-12', totalCopies: 8, availableCopies: 5 },
    { id: 'lib-2', isbn: '978-9966-49-204-3', title: 'Hadithi za Abunuwasi', author: 'Wallah Bin Wallah', category: 'Kiswahili', shelf: 'K-04', totalCopies: 10, availableCopies: 7 },
    { id: 'lib-3', isbn: '978-9966-10-445-8', title: 'Wangari Maathai: Planting Peace', author: 'Grace W. Githae', category: 'Biography', shelf: 'B-02', totalCopies: 6, availableCopies: 4 },
    { id: 'lib-4', isbn: '978-9966-01-889-2', title: 'Wildlife of the Maasai Mara', author: 'David K. Maina', category: 'Science', shelf: 'S-07', totalCopies: 5, availableCopies: 2 },
    { id: 'lib-5', isbn: '978-9966-51-312-9', title: 'Siku Njema (Abridged)', author: 'Ken Walibora', category: 'Kiswahili', shelf: 'K-09', totalCopies: 7, availableCopies: 5 },
  ];

  const libraryLoans: LibraryLoan[] = [
    { id: 'ln-1', bookId: 'lib-1', bookTitle: 'The River and the Source (Junior Ed.)', studentName: 'Stacy Wanjiku', admissionNumber: 'MR-2026-077', borrowedDate: addDaysISO(TODAY_ISO, -21), dueDate: addDaysISO(TODAY_ISO, -7), status: 'Overdue' },
    { id: 'ln-2', bookId: 'lib-4', bookTitle: 'Wildlife of the Maasai Mara', studentName: 'Victor Ochieng', admissionNumber: 'MR-2026-052', borrowedDate: addDaysISO(TODAY_ISO, -18), dueDate: addDaysISO(TODAY_ISO, -4), status: 'Overdue' },
    { id: 'ln-3', bookId: 'lib-2', bookTitle: 'Hadithi za Abunuwasi', studentName: 'Mercy Akinyi', admissionNumber: 'MR-2026-064', borrowedDate: addDaysISO(TODAY_ISO, -6), dueDate: addDaysISO(TODAY_ISO, 8), status: 'Borrowed' },
    { id: 'ln-4', bookId: 'lib-3', bookTitle: 'Wangari Maathai: Planting Peace', studentName: 'Daniel Kiprop', admissionNumber: 'MR-2026-088', borrowedDate: addDaysISO(TODAY_ISO, -14), dueDate: addDaysISO(TODAY_ISO, 0), returnedDate: TODAY_ISO, status: 'Returned' },
  ];

  // Exams
  const examEvents: ExamEvent[] = [
    { id: 'ex-1', name: 'End of Term 3 Assessment', subject: 'Mathematics', grade: 4, date: addDaysISO(TODAY_ISO, -2), time: '08:30 EAT', venue: 'Block B', status: 'Completed' },
    { id: 'ex-2', name: 'End of Term 3 Assessment', subject: 'English', grade: 4, date: addDaysISO(TODAY_ISO, -1), time: '08:30 EAT', venue: 'Block B', status: 'Marks Missing' },
    { id: 'ex-3', name: 'End of Term 3 Assessment', subject: 'Kiswahili', grade: 1, date: addDaysISO(TODAY_ISO, 1), time: '09:00 EAT', venue: 'Block A', status: 'Scheduled' },
    { id: 'ex-4', name: 'KPSEA Mock Paper', subject: 'Science & Tech', grade: 6, date: addDaysISO(TODAY_ISO, 2), time: '08:30 EAT', venue: 'Hall 1', status: 'Scheduled' },
    { id: 'ex-5', name: 'End of Term 3 Assessment', subject: 'Social Studies', grade: 5, date: addDaysISO(TODAY_ISO, 3), time: '10:30 EAT', venue: 'Block C', status: 'Scheduled' },
  ];

  const examSubjects = ['Mathematics', 'English', 'Kiswahili', 'Science & Tech', 'Social Studies'];
  const examMarks: ExamMark[] = [];
  // Seed marks for Grade 1 Blue, Grade 4 Yellow, Grade 6 Blue (and keep a few missing for alert!)
  const markStudents = students.filter(
    (s) =>
      (s.grade === 1 && s.stream === 'Blue') ||
      (s.grade === 4 && s.stream === 'Yellow') ||
      (s.grade === 6 && s.stream === 'Blue') ||
      s.guardianId === 'g-demo',
  );
  markStudents.forEach((s, idx) => {
    examSubjects.forEach((sub, sIdx) => {
      const isMissing = s.grade === 4 && s.stream === 'Yellow' && sub === 'English' && idx % 5 === 0 && s.guardianId !== 'g-demo';
      const base = 58 + ((idx * 11 + sIdx * 13) % 36);
      examMarks.push({
        id: `mk-${s.id}-${sub}`,
        studentId: s.id,
        admissionNumber: s.admissionNumber,
        studentName: s.name,
        grade: s.grade,
        stream: s.stream,
        term: `${CURRENT_TERM} ${CURRENT_YEAR}`,
        subject: sub,
        score: isMissing ? null : Math.min(97, base),
      });
    });
  });

  // Historical class register submissions (including a previous day to show admin-only correction!)
  const g1Blue = students.filter((s) => s.grade === 1 && s.stream === 'Blue' && s.status === 'Active');
  const g2Yellow = students.filter((s) => s.grade === 2 && s.stream === 'Yellow' && s.status === 'Active');

  const registerSubmissions: RegisterSubmission[] = [
    {
      id: 'reg-prev-1',
      date: addDaysISO(TODAY_ISO, -1),
      lesson: 'Lesson 1 (08:00)',
      grade: 1,
      stream: 'Blue',
      teacherId: 't1',
      teacherName: 'Mary Akinyi',
      submittedAt: `${addDaysISO(TODAY_ISO, -1)}T08:42:00+03:00`,
      syncStatus: 'synced',
      entries: g1Blue.map((s, idx) => ({
        admissionNumber: s.admissionNumber,
        studentName: s.name,
        status: idx === 3 ? 'Absent' : idx === 7 ? 'Late' : 'Present',
      })),
      corrections: [],
    },
    {
      id: 'reg-today-1',
      date: TODAY_ISO,
      lesson: 'Lesson 1 (08:00)',
      grade: 2,
      stream: 'Yellow',
      teacherId: 't1',
      teacherName: 'Mary Akinyi',
      submittedAt: `${TODAY_ISO}T08:38:00+03:00`,
      syncStatus: 'synced',
      entries: g2Yellow.map((s, idx) => ({
        admissionNumber: s.admissionNumber,
        studentName: s.name,
        status: idx === 2 ? 'Late' : 'Present',
      })),
      corrections: [],
    },
  ];

  // Initial audit logs
  const auditLogs: AuditLogEntry[] = [
    {
      id: 'au-1',
      timestamp: `${TODAY_ISO}T09:10:00+03:00`,
      actor: 'David Njoroge (Bursar)',
      role: 'Bursar',
      domain: 'Finance',
      action: 'STK Push Payment Matched',
      detail: 'Matched KES 48,000 (UKP5509J8K) to MR-2026-014.',
    },
    {
      id: 'au-2',
      timestamp: `${TODAY_ISO}T08:38:00+03:00`,
      actor: 'Mary Akinyi (Teacher)',
      role: 'Teacher',
      domain: 'Registration',
      action: 'Class Register Submitted',
      detail: 'Grade 2 Yellow · Lesson 1 (08:00) · 10 students marked.',
    },
    {
      id: 'au-3',
      timestamp: `${TODAY_ISO}T08:15:00+03:00`,
      actor: 'Peter Otieno (Transport)',
      role: 'Transport officer',
      domain: 'Transport',
      action: 'Expense Submitted',
      detail: 'Requested KES 68,500 for Bus KDA 412B brake service.',
    },
    {
      id: 'au-4',
      timestamp: `${addDaysISO(TODAY_ISO, -1)}T16:05:00+03:00`,
      actor: 'Samuel Kiptoo (Registrar)',
      role: 'Registrar',
      domain: 'KEMIS',
      action: 'KEMIS Flagged Needs Fixing',
      detail: 'MR-2026-017 surname spelling discrepancy noted.',
    },
    {
      id: 'au-5',
      timestamp: `${addDaysISO(TODAY_ISO, -1)}T14:12:00+03:00`,
      actor: 'Beatrice Mwangi (Principal)',
      role: 'Admin',
      domain: 'Approvals',
      action: 'Expense Approved',
      detail: 'Approved KES 42,000 for Wakulima Fresh Suppliers.',
    },
  ];

  const nowISO = new Date().toISOString();
  const lastSynced: Record<DomainKey, string> = {
    registration: nowISO,
    finance: nowISO,
    teachers: nowISO,
    transport: nowISO,
    students: nowISO,
    kitchen: nowISO,
    sports: nowISO,
    uniform: nowISO,
    books: nowISO,
    library: nowISO,
    exams: nowISO,
    parent: nowISO,
    audit: nowISO,
  };

  return {
    students,
    streams,
    guardians,
    teachers,
    timetable,
    leaveRequests,
    buses,
    routes,
    tripLogs,
    feeStructures,
    invoices,
    payments,
    expenses,
    approvals,
    smsLogs,
    notices,
    weeklyMenu,
    mealCounts,
    suppliers,
    kitchenStock,
    sportsTeams,
    sportsFixtures,
    sportsEquipment,
    uniformItems,
    uniformIssues,
    textbooks,
    textbookIssues,
    libraryBooks,
    libraryLoans,
    examEvents,
    examMarks,
    registerSubmissions,
    auditLogs,
    lastSynced,
    nextAdmSeq: seq,
  };
}

export type SchoolState = ReturnType<typeof buildSeedState>;

const STORAGE_KEY = 'mlimani_ridge_sms_v1';

// ============================================================================
// 5. REACT CONTEXT & STATE MUTATIONS
// ============================================================================

export interface AdmitStudentPayload {
  name: string;
  grade: GradeLevel;
  passedInterview: boolean;
  forcedStream?: StreamName;
  overrideOverflow?: boolean;
}

export interface AdmitStudentResult {
  ok: boolean;
  student?: Student;
  error?: string;
}

export interface SchoolContextValue {
  state: SchoolState;
  role: UserRole;
  setRole: (role: UserRole) => void;
  isOffline: boolean;
  setIsOffline: (offline: boolean) => void;
  pendingSyncCount: number;
  syncDomain: (domain: DomainKey) => void;
  syncAll: () => void;
  resetDemoData: () => void;
  activeTeacherId: string;
  demoParentId: string;
  // Registration
  admitStudent: (payload: AdmitStudentPayload) => AdmitStudentResult;
  updateStudentStatus: (admissionNumber: string, status: StudentStatus) => void;
  updateStreamCapacity: (grade: GradeLevel, stream: StreamName, newCapacity: number) => void;
  updateKemisRecord: (admissionNumber: string, patch: Partial<Omit<KemisRecord, 'admissionNumber'>>) => void;
  submitClassRegister: (params: {
    grade: GradeLevel;
    stream: StreamName;
    lesson: string;
    date: string;
    entries: RegisterEntry[];
  }) => { ok: boolean; savedOffline: boolean; id: string };
  updateSameDayRegister: (submissionId: string, entries: RegisterEntry[]) => { ok: boolean; error?: string };
  adminCorrectRegister: (submissionId: string, entries: RegisterEntry[], reason: string) => { ok: boolean; error?: string };
  // Finance
  matchPayment: (paymentId: string, admissionNumber: string) => void;
  sendStkPushMock: (admissionNumber: string, phone: string, amountKES: number) => MpesaPayment;
  addExpense: (expense: Omit<ExpenseRecord, 'id' | 'status'>) => void;
  // Approvals
  decideApproval: (approvalId: string, decision: 'Approved' | 'Rejected', note?: string) => void;
  // Teachers
  updateTeacherAttendance: (teacherId: string, status: Teacher['attendanceToday']) => void;
  decideLeave: (leaveId: string, status: 'Approved' | 'Rejected') => void;
  requestLeave: (leave: Omit<LeaveRequest, 'id' | 'status'>) => void;
  // Transport
  addTripLog: (trip: Omit<TripLog, 'id'>) => void;
  updateBusExpiry: (busId: string, field: 'insuranceExpiry' | 'inspectionExpiry', date: string) => void;
  // Students & SMS
  sendSms: (recipientName: string, phone: string, message: string, category: SmsMessage['category']) => void;
  // Kitchen
  logMealCount: (planned: number, served: number, staff: number, note: string) => void;
  adjustKitchenStock: (itemId: string, delta: number) => void;
  // Sports
  recordFixtureResult: (fixtureId: string, result: string) => void;
  addFixture: (fixture: Omit<SportsFixture, 'id' | 'status'>) => void;
  // Uniform
  issueUniform: (itemId: string, admissionNumber: string, qty: number, paymentStatus: UniformIssue['paymentStatus']) => void;
  restockUniform: (itemId: string, qty: number) => void;
  // Books
  issueTextbook: (bookId: string, admissionNumber: string) => void;
  returnTextbook: (issueId: string) => void;
  // Library
  borrowLibraryBook: (bookId: string, admissionNumber: string) => void;
  returnLibraryBook: (loanId: string) => void;
  // Exams
  updateExamMark: (studentId: string, subject: string, score: number | null) => void;
  // Alerts helper
  getAlerts: () => AlertItem[];
}

const SchoolContext = createContext<SchoolContextValue | null>(null);

function makeAudit(role: UserRole, domain: string, action: string, detail: string): AuditLogEntry {
  return {
    id: `au-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    actor: ROLE_USER_NAME[role],
    role,
    domain,
    action,
    detail,
  };
}

export const SchoolProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<SchoolState>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        return JSON.parse(saved) as SchoolState;
      }
    } catch {
      // ignore corrupted storage
    }
    return buildSeedState();
  });

  const [role, setRole] = useState<UserRole>('Admin');
  const [isOffline, setIsOffline] = useState<boolean>(false);

  const activeTeacherId = 't1'; // Mary Akinyi (Grade 1 Blue & Grade 2 Yellow)
  const demoParentId = 'g-demo'; // Grace Wanjiku Kamau

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // storage quota safe
    }
  }, [state]);

  // Auto-sync queued offline items when coming back online
  useEffect(() => {
    if (!isOffline) {
      setState((prev) => {
        const hasPendingReg = prev.registerSubmissions.some((r) => r.syncStatus === 'pending_offline');
        const hasPendingSms = prev.smsLogs.some((m) => m.status === 'Queued offline');
        if (!hasPendingReg && !hasPendingSms) return prev;
        const now = new Date().toISOString();
        return {
          ...prev,
          registerSubmissions: prev.registerSubmissions.map((r) =>
            r.syncStatus === 'pending_offline' ? { ...r, syncStatus: 'synced' } : r,
          ),
          smsLogs: prev.smsLogs.map((m) =>
            m.status === 'Queued offline' ? { ...m, status: 'Delivered' } : m,
          ),
          lastSynced: {
            ...prev.lastSynced,
            registration: now,
            students: now,
          },
          auditLogs: [
            makeAudit(role, 'System', 'Offline Queue Synced', 'Pending class registers and queued SMS delivered.'),
            ...prev.auditLogs,
          ],
        };
      });
    }
  }, [isOffline, role]);

  const pendingSyncCount =
    state.registerSubmissions.filter((r) => r.syncStatus === 'pending_offline').length +
    state.smsLogs.filter((m) => m.status === 'Queued offline').length;

  const syncDomain = useCallback((domain: DomainKey) => {
    if (isOffline) return;
    setState((prev) => ({
      ...prev,
      lastSynced: { ...prev.lastSynced, [domain]: new Date().toISOString() },
    }));
  }, [isOffline]);

  const syncAll = useCallback(() => {
    if (isOffline) return;
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      registerSubmissions: prev.registerSubmissions.map((r) => ({ ...r, syncStatus: 'synced' })),
      smsLogs: prev.smsLogs.map((m) => (m.status === 'Queued offline' ? { ...m, status: 'Delivered' } : m)),
      lastSynced: {
        registration: now,
        finance: now,
        teachers: now,
        transport: now,
        students: now,
        kitchen: now,
        sports: now,
        uniform: now,
        books: now,
        library: now,
        exams: now,
        parent: now,
        audit: now,
      },
    }));
  }, [isOffline]);

  const resetDemoData = useCallback(() => {
    const fresh = buildSeedState();
    setState(fresh);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
    } catch {
      // ignore
    }
  }, []);

  const admitStudent = useCallback(
    (payload: AdmitStudentPayload): AdmitStudentResult => {
      if (!payload.name.trim()) {
        return { ok: false, error: 'Please enter the student full name.' };
      }
      if (!payload.passedInterview) {
        return { ok: false, error: 'Confirm the student passed the interview before admitting.' };
      }

      const gradeStreams = state.streams.filter((s) => s.grade === payload.grade);
      const counts = gradeStreams.map((sc) => {
        const activeCount = state.students.filter(
          (st) => st.grade === payload.grade && st.stream === sc.stream && st.status === 'Active',
        ).length;
        return { ...sc, activeCount, freeSpots: sc.capacity - activeCount };
      });

      const available = counts.filter((c) => c.freeSpots > 0).sort((a, b) => a.activeCount - b.activeCount);

      let chosenStream: StreamName | undefined;
      if (available.length > 0) {
        chosenStream = available[0].stream;
      } else if (payload.overrideOverflow && payload.forcedStream) {
        chosenStream = payload.forcedStream;
      } else {
        return {
          ok: false,
          error: `No spots available in Grade ${payload.grade}. Choose an overflow decision below.`,
        };
      }

      const admNum = `MR-${CURRENT_YEAR}-${String(state.nextAdmSeq).padStart(3, '0')}`;
      const newId = `stu-${state.nextAdmSeq}`;
      const baseFee = GRADE_TERM_FEES[payload.grade];

      const newStudent: Student = {
        id: newId,
        admissionNumber: admNum,
        name: payload.name.trim(),
        gender: 'M',
        grade: payload.grade,
        stream: chosenStream,
        year: CURRENT_YEAR,
        term: CURRENT_TERM,
        status: 'Active',
        dateAdmitted: getTodayISO(),
        passedInterview: true,
        guardianId: 'g-demo',
        transportRouteId: null,
        boardingStatus: 'Lunch Program',
        healthNote: 'Pending intake review',
        disciplineNote: 'Good standing',
        feeBalanceKES: baseFee,
        termFeeKES: baseFee,
        feePaidKES: 0,
        kemis: {
          admissionNumber: admNum,
          upi: '',
          status: 'Not registered',
          dateRegistered: '',
          note: 'Newly admitted — pending UPI registration.',
        },
      };

      setState((prev) => ({
        ...prev,
        students: [newStudent, ...prev.students],
        nextAdmSeq: prev.nextAdmSeq + 1,
        streams:
          payload.overrideOverflow && chosenStream
            ? prev.streams.map((sc) =>
                sc.grade === payload.grade && sc.stream === chosenStream && sc.capacity <= counts.find((c) => c.stream === chosenStream)!.activeCount
                  ? { ...sc, capacity: sc.capacity + 1 }
                  : sc,
              )
            : prev.streams,
        invoices: [
          {
            id: `inv-${newId}`,
            invoiceNumber: `INV-26-${1100 + prev.nextAdmSeq}`,
            studentId: newId,
            admissionNumber: admNum,
            studentName: newStudent.name,
            grade: newStudent.grade,
            term: `${CURRENT_TERM} ${CURRENT_YEAR}`,
            totalKES: baseFee,
            paidKES: 0,
            dueDate: addDaysISO(getTodayISO(), 21),
            status: 'Partial',
          },
          ...prev.invoices,
        ],
        auditLogs: [
          makeAudit(
            role,
            'Registration',
            'Student Admitted',
            `${newStudent.name} (${admNum}) placed in Grade ${newStudent.grade} ${chosenStream}${payload.overrideOverflow ? ' [Capacity expanded]' : ''}.`,
          ),
          ...prev.auditLogs,
        ],
      }));

      return { ok: true, student: newStudent };
    },
    [state.streams, state.students, state.nextAdmSeq, role],
  );

  const updateStudentStatus = useCallback(
    (admissionNumber: string, status: StudentStatus) => {
      setState((prev) => {
        const target = prev.students.find((s) => s.admissionNumber === admissionNumber);
        if (!target) return prev;
        return {
          ...prev,
          students: prev.students.map((s) =>
            s.admissionNumber === admissionNumber ? { ...s, status } : s,
          ),
          auditLogs: [
            makeAudit(
              role,
              'Registration',
              'Student Status Updated',
              `${target.name} (${admissionNumber}) changed from ${target.status} to ${status}.`,
            ),
            ...prev.auditLogs,
          ],
        };
      });
    },
    [role],
  );

  const updateStreamCapacity = useCallback(
    (grade: GradeLevel, stream: StreamName, newCapacity: number) => {
      setState((prev) => ({
        ...prev,
        streams: prev.streams.map((s) =>
          s.grade === grade && s.stream === stream ? { ...s, capacity: Math.max(1, newCapacity) } : s,
        ),
        auditLogs: [
          makeAudit(role, 'Registration', 'Stream Capacity Changed', `Grade ${grade} ${stream} set to ${newCapacity} spots.`),
          ...prev.auditLogs,
        ],
      }));
    },
    [role],
  );

  const updateKemisRecord = useCallback(
    (admissionNumber: string, patch: Partial<Omit<KemisRecord, 'admissionNumber'>>) => {
      setState((prev) => ({
        ...prev,
        students: prev.students.map((s) =>
          s.admissionNumber === admissionNumber
            ? { ...s, kemis: { ...s.kemis, ...patch } }
            : s,
        ),
        auditLogs: [
          makeAudit(
            role,
            'KEMIS',
            'KEMIS Record Updated',
            `${admissionNumber} updated (${patch.status ?? 'fields edited'}${patch.upi ? ` · UPI ${patch.upi}` : ''}).`,
          ),
          ...prev.auditLogs,
        ],
      }));
    },
    [role],
  );

  const submitClassRegister = useCallback(
    (params: { grade: GradeLevel; stream: StreamName; lesson: string; date: string; entries: RegisterEntry[] }) => {
      const id = `reg-${Date.now()}`;
      const teacher = state.teachers.find((t) => t.id === activeTeacherId);
      const teacherName = role === 'Admin' ? 'Beatrice Mwangi' : teacher?.name ?? 'Teacher';
      const savedOffline = isOffline;
      const newSub: RegisterSubmission = {
        id,
        date: params.date,
        lesson: params.lesson,
        grade: params.grade,
        stream: params.stream,
        teacherId: activeTeacherId,
        teacherName,
        submittedAt: new Date().toISOString(),
        syncStatus: savedOffline ? 'pending_offline' : 'synced',
        entries: params.entries,
        corrections: [],
      };
      setState((prev) => ({
        ...prev,
        registerSubmissions: [newSub, ...prev.registerSubmissions],
        lastSynced: savedOffline
          ? prev.lastSynced
          : { ...prev.lastSynced, registration: new Date().toISOString() },
        auditLogs: [
          makeAudit(
            role,
            'Registration',
            savedOffline ? 'Register Saved Offline' : 'Class Register Submitted',
            `Grade ${params.grade} ${params.stream} · ${params.lesson} · ${params.entries.length} students.`,
          ),
          ...prev.auditLogs,
        ],
      }));
      return { ok: true, savedOffline, id };
    },
    [state.teachers, isOffline, role],
  );

  const updateSameDayRegister = useCallback(
    (submissionId: string, entries: RegisterEntry[]) => {
      const target = state.registerSubmissions.find((r) => r.id === submissionId);
      if (!target) return { ok: false, error: 'Register not found.' };
      if (target.date !== getTodayISO() && role !== 'Admin') {
        return { ok: false, error: 'Teachers can only edit registers on the same day.' };
      }
      setState((prev) => ({
        ...prev,
        registerSubmissions: prev.registerSubmissions.map((r) =>
          r.id === submissionId
            ? {
                ...r,
                entries,
                syncStatus: isOffline ? 'pending_offline' : 'synced',
                submittedAt: new Date().toISOString(),
              }
            : r,
        ),
        auditLogs: [
          makeAudit(
            role,
            'Registration',
            'Same-Day Register Updated',
            `Grade ${target.grade} ${target.stream} · ${target.lesson} (${formatDateDDMMYYYY(target.date)}).`,
          ),
          ...prev.auditLogs,
        ],
      }));
      return { ok: true };
    },
    [state.registerSubmissions, role, isOffline],
  );

  const adminCorrectRegister = useCallback(
    (submissionId: string, entries: RegisterEntry[], reason: string) => {
      if (role !== 'Admin') {
        return { ok: false, error: 'Only Admin can correct previous-day registers.' };
      }
      if (!reason.trim()) {
        return { ok: false, error: 'A correction reason is required.' };
      }
      const target = state.registerSubmissions.find((r) => r.id === submissionId);
      if (!target) return { ok: false, error: 'Register not found.' };
      const changedCount = entries.filter((e) => {
        const old = target.entries.find((x) => x.admissionNumber === e.admissionNumber);
        return old && old.status !== e.status;
      }).length;

      setState((prev) => ({
        ...prev,
        registerSubmissions: prev.registerSubmissions.map((r) =>
          r.id === submissionId
            ? {
                ...r,
                entries,
                corrections: [
                  {
                    id: `cor-${Date.now()}`,
                    correctedBy: ROLE_USER_NAME[role],
                    correctedAt: new Date().toISOString(),
                    reason: reason.trim(),
                    changedCount,
                  },
                  ...r.corrections,
                ],
              }
            : r,
        ),
        auditLogs: [
          makeAudit(
            role,
            'Registration',
            'Admin Register Correction',
            `Grade ${target.grade} ${target.stream} (${formatDateDDMMYYYY(target.date)}) · ${changedCount} changed. Reason: ${reason.trim()}`,
          ),
          ...prev.auditLogs,
        ],
      }));
      return { ok: true };
    },
    [state.registerSubmissions, role],
  );

  // Finance
  const matchPayment = useCallback(
    (paymentId: string, admissionNumber: string) => {
      setState((prev) => {
        const payment = prev.payments.find((p) => p.id === paymentId);
        const student = prev.students.find((s) => s.admissionNumber === admissionNumber);
        if (!payment || !student) return prev;
        const newPaid = student.feePaidKES + payment.amountKES;
        const newBal = Math.max(0, student.termFeeKES - newPaid);
        return {
          ...prev,
          payments: prev.payments.map((p) =>
            p.id === paymentId
              ? { ...p, matchedStudentId: student.id, accountNumber: student.admissionNumber, status: 'Matched' }
              : p,
          ),
          students: prev.students.map((s) =>
            s.id === student.id ? { ...s, feePaidKES: newPaid, feeBalanceKES: newBal } : s,
          ),
          invoices: prev.invoices.map((inv) =>
            inv.studentId === student.id
              ? { ...inv, paidKES: newPaid, status: newBal === 0 ? 'Paid' : 'Partial' }
              : inv,
          ),
          auditLogs: [
            makeAudit(role, 'Finance', 'Unmatched Payment Reconciled', `${payment.receiptCode} (${formatKES(payment.amountKES)}) matched to ${student.name} (${admissionNumber}).`),
            ...prev.auditLogs,
          ],
        };
      });
    },
    [role],
  );

  const sendStkPushMock = useCallback(
    (admissionNumber: string, phone: string, amountKES: number): MpesaPayment => {
      const code = `UKR${Math.floor(1000 + Math.random() * 8999)}X${String.fromCharCode(65 + Math.floor(Math.random() * 25))}`;
      const student = state.students.find((s) => s.admissionNumber === admissionNumber);
      const payment: MpesaPayment = {
        id: `pay-${Date.now()}`,
        receiptCode: code,
        paybill: '408210',
        accountNumber: admissionNumber,
        payerName: student ? `GUARDIAN OF ${student.name.toUpperCase()}` : 'MPESA PAYER',
        payerPhone: phone,
        amountKES,
        paidAt: new Date().toISOString(),
        matchedStudentId: student?.id ?? null,
        status: student ? 'Matched' : 'Unmatched',
        method: 'M-Pesa STK Push',
      };
      setState((prev) => {
        const updatedStudents = student
          ? prev.students.map((s) =>
              s.id === student.id
                ? {
                    ...s,
                    feePaidKES: s.feePaidKES + amountKES,
                    feeBalanceKES: Math.max(0, s.termFeeKES - (s.feePaidKES + amountKES)),
                  }
                : s,
            )
          : prev.students;
        return {
          ...prev,
          payments: [payment, ...prev.payments],
          students: updatedStudents,
          auditLogs: [
            makeAudit(role, 'Finance', 'STK Push Completed (Mock)', `${formatKES(amountKES)} from ${phone} for ${admissionNumber} (${code}).`),
            ...prev.auditLogs,
          ],
        };
      });
      return payment;
    },
    [state.students, role],
  );

  const addExpense = useCallback(
    (expense: Omit<ExpenseRecord, 'id' | 'status'>) => {
      const needsApproval = expense.amountKES > 50000;
      const newExp: ExpenseRecord = {
        ...expense,
        id: `exp-${Date.now()}`,
        status: needsApproval ? 'Pending approval' : 'Approved',
      };
      setState((prev) => ({
        ...prev,
        expenses: [newExp, ...prev.expenses],
        approvals: needsApproval
          ? [
              {
                id: `apr-${Date.now()}`,
                type: 'Expense',
                title: expense.title,
                detail: `Over KES 50,000 limit · ${expense.vendor}`,
                amountKES: expense.amountKES,
                requestedBy: expense.requestedBy,
                requestedAt: new Date().toISOString(),
                status: 'Pending',
              },
              ...prev.approvals,
            ]
          : prev.approvals,
        auditLogs: [
          makeAudit(role, 'Finance', 'Expense Recorded', `${expense.title} · ${formatKES(expense.amountKES)} (${newExp.status}).`),
          ...prev.auditLogs,
        ],
      }));
    },
    [role],
  );

  const decideApproval = useCallback(
    (approvalId: string, decision: 'Approved' | 'Rejected', note?: string) => {
      setState((prev) => {
        const item = prev.approvals.find((a) => a.id === approvalId);
        if (!item) return prev;
        return {
          ...prev,
          approvals: prev.approvals.map((a) =>
            a.id === approvalId ? { ...a, status: decision, decisionNote: note } : a,
          ),
          expenses: prev.expenses.map((e) =>
            e.title === item.title && e.status === 'Pending approval'
              ? { ...e, status: decision === 'Approved' ? 'Approved' : 'Rejected' }
              : e,
          ),
          auditLogs: [
            makeAudit(role, 'Approvals', `${item.type} ${decision}`, `${item.title} (${formatKES(item.amountKES)}).`),
            ...prev.auditLogs,
          ],
        };
      });
    },
    [role],
  );

  // Teachers
  const updateTeacherAttendance = useCallback(
    (teacherId: string, status: Teacher['attendanceToday']) => {
      setState((prev) => ({
        ...prev,
        teachers: prev.teachers.map((t) =>
          t.id === teacherId ? { ...t, attendanceToday: status } : t,
        ),
        auditLogs: [
          makeAudit(role, 'Teachers', 'Attendance Updated', `Teacher ${teacherId} marked ${status}.`),
          ...prev.auditLogs,
        ],
      }));
    },
    [role],
  );

  const decideLeave = useCallback(
    (leaveId: string, status: 'Approved' | 'Rejected') => {
      setState((prev) => {
        const lv = prev.leaveRequests.find((l) => l.id === leaveId);
        return {
          ...prev,
          leaveRequests: prev.leaveRequests.map((l) => (l.id === leaveId ? { ...l, status } : l)),
          teachers: lv
            ? prev.teachers.map((t) => (t.id === lv.teacherId ? { ...t, leaveStatus: status === 'Approved' ? 'Approved' : 'None' } : t))
            : prev.teachers,
          auditLogs: [
            makeAudit(role, 'Teachers', `Leave ${status}`, `${lv?.teacherName ?? ''} · ${lv?.type ?? ''} leave.`),
            ...prev.auditLogs,
          ],
        };
      });
    },
    [role],
  );

  const requestLeave = useCallback(
    (leave: Omit<LeaveRequest, 'id' | 'status'>) => {
      setState((prev) => ({
        ...prev,
        leaveRequests: [{ ...leave, id: `lv-${Date.now()}`, status: 'Pending' }, ...prev.leaveRequests],
        auditLogs: [
          makeAudit(role, 'Teachers', 'Leave Requested', `${leave.teacherName} (${formatDateDDMMYYYY(leave.startDate)} – ${formatDateDDMMYYYY(leave.endDate)}).`),
          ...prev.auditLogs,
        ],
      }));
    },
    [role],
  );

  // Transport
  const addTripLog = useCallback(
    (trip: Omit<TripLog, 'id'>) => {
      setState((prev) => ({
        ...prev,
        tripLogs: [{ ...trip, id: `tr-${Date.now()}` }, ...prev.tripLogs],
        auditLogs: [
          makeAudit(role, 'Transport', 'Trip Logged', `${trip.regNumber} · ${trip.routeName} (${trip.shift}).`),
          ...prev.auditLogs,
        ],
      }));
    },
    [role],
  );

  const updateBusExpiry = useCallback(
    (busId: string, field: 'insuranceExpiry' | 'inspectionExpiry', date: string) => {
      setState((prev) => ({
        ...prev,
        buses: prev.buses.map((b) => (b.id === busId ? { ...b, [field]: date } : b)),
        auditLogs: [
          makeAudit(role, 'Transport', 'Compliance Date Updated', `${busId} ${field === 'insuranceExpiry' ? 'insurance' : 'inspection'} renewed to ${formatDateDDMMYYYY(date)}.`),
          ...prev.auditLogs,
        ],
      }));
    },
    [role],
  );

  // SMS
  const sendSms = useCallback(
    (recipientName: string, phone: string, message: string, category: SmsMessage['category']) => {
      const status: SmsMessage['status'] = isOffline ? 'Queued offline' : 'Delivered';
      setState((prev) => ({
        ...prev,
        smsLogs: [
          {
            id: `sms-${Date.now()}`,
            recipientName,
            phone,
            message,
            category,
            sentAt: new Date().toISOString(),
            sentBy: ROLE_USER_NAME[role],
            status,
          },
          ...prev.smsLogs,
        ],
        auditLogs: [
          makeAudit(role, 'Students & Parents', isOffline ? 'SMS Queued Offline' : 'SMS Sent', `${recipientName} (${category}).`),
          ...prev.auditLogs,
        ],
      }));
    },
    [isOffline, role],
  );

  // Kitchen
  const logMealCount = useCallback(
    (planned: number, served: number, staff: number, note: string) => {
      setState((prev) => ({
        ...prev,
        mealCounts: [
          { id: `mc-${Date.now()}`, date: getTodayISO(), plannedCount: planned, servedCount: served, staffCount: staff, note },
          ...prev.mealCounts,
        ],
        auditLogs: [
          makeAudit(role, 'Kitchen', 'Daily Meal Count Logged', `${served}/${planned} students, ${staff} staff.`),
          ...prev.auditLogs,
        ],
      }));
    },
    [role],
  );

  const adjustKitchenStock = useCallback(
    (itemId: string, delta: number) => {
      setState((prev) => {
        const item = prev.kitchenStock.find((k) => k.id === itemId);
        if (!item) return prev;
        return {
          ...prev,
          kitchenStock: prev.kitchenStock.map((k) =>
            k.id === itemId
              ? { ...k, quantity: Math.max(0, k.quantity + delta), lastRestocked: delta > 0 ? getTodayISO() : k.lastRestocked }
              : k,
          ),
          auditLogs: [
            makeAudit(role, 'Kitchen', 'Kitchen Stock Updated', `${item.name} ${delta > 0 ? `+${delta}` : delta} ${item.unit}.`),
            ...prev.auditLogs,
          ],
        };
      });
    },
    [role],
  );

  // Sports
  const recordFixtureResult = useCallback(
    (fixtureId: string, result: string) => {
      setState((prev) => ({
        ...prev,
        sportsFixtures: prev.sportsFixtures.map((f) =>
          f.id === fixtureId ? { ...f, status: 'Completed', result } : f,
        ),
        auditLogs: [
          makeAudit(role, 'Sports', 'Fixture Result Recorded', `${fixtureId}: ${result}.`),
          ...prev.auditLogs,
        ],
      }));
    },
    [role],
  );

  const addFixture = useCallback(
    (fixture: Omit<SportsFixture, 'id' | 'status'>) => {
      setState((prev) => ({
        ...prev,
        sportsFixtures: [{ ...fixture, id: `fx-${Date.now()}`, status: 'Upcoming' }, ...prev.sportsFixtures],
        auditLogs: [
          makeAudit(role, 'Sports', 'Fixture Added', `${fixture.teamName} vs ${fixture.opponent} on ${formatDateDDMMYYYY(fixture.date)}.`),
          ...prev.auditLogs,
        ],
      }));
    },
    [role],
  );

  // Uniform
  const issueUniform = useCallback(
    (itemId: string, admissionNumber: string, qty: number, paymentStatus: UniformIssue['paymentStatus']) => {
      setState((prev) => {
        const item = prev.uniformItems.find((u) => u.id === itemId);
        const stu = prev.students.find((s) => s.admissionNumber === admissionNumber);
        if (!item || !stu || item.quantity < qty) return prev;
        return {
          ...prev,
          uniformItems: prev.uniformItems.map((u) => (u.id === itemId ? { ...u, quantity: u.quantity - qty } : u)),
          uniformIssues: [
            {
              id: `ui-${Date.now()}`,
              date: getTodayISO(),
              studentName: stu.name,
              admissionNumber: stu.admissionNumber,
              itemName: item.name,
              size: item.size,
              qty,
              totalKES: item.priceKES * qty,
              paymentStatus,
            },
            ...prev.uniformIssues,
          ],
          auditLogs: [
            makeAudit(role, 'Uniform', 'Uniform Issued', `${qty}× ${item.name} (Size ${item.size}) to ${stu.name}.`),
            ...prev.auditLogs,
          ],
        };
      });
    },
    [role],
  );

  const restockUniform = useCallback(
    (itemId: string, qty: number) => {
      setState((prev) => {
        const item = prev.uniformItems.find((u) => u.id === itemId);
        if (!item) return prev;
        return {
          ...prev,
          uniformItems: prev.uniformItems.map((u) => (u.id === itemId ? { ...u, quantity: u.quantity + qty } : u)),
          auditLogs: [
            makeAudit(role, 'Uniform', 'Uniform Restocked', `+${qty} ${item.name} (Size ${item.size}).`),
            ...prev.auditLogs,
          ],
        };
      });
    },
    [role],
  );

  // Books
  const issueTextbook = useCallback(
    (bookId: string, admissionNumber: string) => {
      setState((prev) => {
        const bk = prev.textbooks.find((b) => b.id === bookId);
        const stu = prev.students.find((s) => s.admissionNumber === admissionNumber);
        if (!bk || !stu || bk.issuedCopies >= bk.totalCopies) return prev;
        return {
          ...prev,
          textbooks: prev.textbooks.map((b) => (b.id === bookId ? { ...b, issuedCopies: b.issuedCopies + 1 } : b)),
          textbookIssues: [
            {
              id: `tbi-${Date.now()}`,
              date: getTodayISO(),
              studentName: stu.name,
              admissionNumber: stu.admissionNumber,
              bookTitle: bk.title,
              grade: bk.grade,
              status: 'Issued',
            },
            ...prev.textbookIssues,
          ],
          auditLogs: [
            makeAudit(role, 'Books', 'Textbook Issued', `${bk.title} issued to ${stu.name}.`),
            ...prev.auditLogs,
          ],
        };
      });
    },
    [role],
  );

  const returnTextbook = useCallback(
    (issueId: string) => {
      setState((prev) => {
        const issue = prev.textbookIssues.find((i) => i.id === issueId);
        if (!issue || issue.status === 'Returned') return prev;
        return {
          ...prev,
          textbookIssues: prev.textbookIssues.map((i) =>
            i.id === issueId ? { ...i, status: 'Returned', returnDate: getTodayISO() } : i,
          ),
          textbooks: prev.textbooks.map((b) =>
            b.title === issue.bookTitle ? { ...b, issuedCopies: Math.max(0, b.issuedCopies - 1) } : b,
          ),
          auditLogs: [
            makeAudit(role, 'Books', 'Textbook Returned', `${issue.bookTitle} returned by ${issue.studentName}.`),
            ...prev.auditLogs,
          ],
        };
      });
    },
    [role],
  );

  // Library
  const borrowLibraryBook = useCallback(
    (bookId: string, admissionNumber: string) => {
      setState((prev) => {
        const bk = prev.libraryBooks.find((b) => b.id === bookId);
        const stu = prev.students.find((s) => s.admissionNumber === admissionNumber);
        if (!bk || !stu || bk.availableCopies <= 0) return prev;
        return {
          ...prev,
          libraryBooks: prev.libraryBooks.map((b) =>
            b.id === bookId ? { ...b, availableCopies: b.availableCopies - 1 } : b,
          ),
          libraryLoans: [
            {
              id: `ln-${Date.now()}`,
              bookId,
              bookTitle: bk.title,
              studentName: stu.name,
              admissionNumber: stu.admissionNumber,
              borrowedDate: getTodayISO(),
              dueDate: addDaysISO(getTodayISO(), 14),
              status: 'Borrowed',
            },
            ...prev.libraryLoans,
          ],
          auditLogs: [
            makeAudit(role, 'Library', 'Book Borrowed', `${bk.title} loaned to ${stu.name}.`),
            ...prev.auditLogs,
          ],
        };
      });
    },
    [role],
  );

  const returnLibraryBook = useCallback(
    (loanId: string) => {
      setState((prev) => {
        const loan = prev.libraryLoans.find((l) => l.id === loanId);
        if (!loan || loan.status === 'Returned') return prev;
        return {
          ...prev,
          libraryLoans: prev.libraryLoans.map((l) =>
            l.id === loanId ? { ...l, status: 'Returned', returnedDate: getTodayISO() } : l,
          ),
          libraryBooks: prev.libraryBooks.map((b) =>
            b.id === loan.bookId ? { ...b, availableCopies: b.availableCopies + 1 } : b,
          ),
          auditLogs: [
            makeAudit(role, 'Library', 'Book Returned', `${loan.bookTitle} returned by ${loan.studentName}.`),
            ...prev.auditLogs,
          ],
        };
      });
    },
    [role],
  );

  // Exams
  const updateExamMark = useCallback(
    (studentId: string, subject: string, score: number | null) => {
      setState((prev) => {
        const existing = prev.examMarks.find((m) => m.studentId === studentId && m.subject === subject);
        if (existing) {
          return {
            ...prev,
            examMarks: prev.examMarks.map((m) =>
              m.id === existing.id ? { ...m, score } : m,
            ),
            auditLogs: [
              makeAudit(role, 'Exams', 'Mark Entered', `${existing.studentName} · ${subject}: ${score === null ? 'Cleared' : score}.`),
              ...prev.auditLogs,
            ],
          };
        }
        const stu = prev.students.find((s) => s.id === studentId);
        if (!stu) return prev;
        return {
          ...prev,
          examMarks: [
            ...prev.examMarks,
            {
              id: `mk-${studentId}-${subject}`,
              studentId,
              admissionNumber: stu.admissionNumber,
              studentName: stu.name,
              grade: stu.grade,
              stream: stu.stream,
              term: `${CURRENT_TERM} ${CURRENT_YEAR}`,
              subject,
              score,
            },
          ],
        };
      });
    },
    [role],
  );

  // Alerts sorted by urgency
  const getAlerts = useCallback((): AlertItem[] => {
    const list: AlertItem[] = [];

    // 1. Expiring bus insurance / inspection
    state.buses.forEach((b) => {
      const insDays = daysUntil(b.insuranceExpiry);
      if (insDays <= 30) {
        list.push({
          id: `al-ins-${b.id}`,
          urgency: insDays <= 7 ? 'high' : 'medium',
          domain: 'transport',
          title: `Bus ${b.regNumber} insurance expiring`,
          detail: insDays <= 0 ? 'Expired today — ground vehicle' : `Expires in ${insDays} days (${formatDateDDMMYYYY(b.insuranceExpiry)})`,
          route: '/transport',
        });
      }
      const inspDays = daysUntil(b.inspectionExpiry);
      if (inspDays <= 30) {
        list.push({
          id: `al-insp-${b.id}`,
          urgency: inspDays <= 7 ? 'high' : 'medium',
          domain: 'transport',
          title: `Bus ${b.regNumber} NTSA inspection due`,
          detail: `Due in ${inspDays} days (${formatDateDDMMYYYY(b.inspectionExpiry)})`,
          route: '/transport',
        });
      }
    });

    // 2. High fee arrears (> KES 25,000)
    const highArrears = state.students.filter((s) => s.status === 'Active' && s.feeBalanceKES >= 25000);
    if (highArrears.length > 0) {
      const totalHigh = highArrears.reduce((acc, s) => acc + s.feeBalanceKES, 0);
      list.push({
        id: 'al-arrears',
        urgency: 'high',
        domain: 'finance',
        title: `${highArrears.length} students with arrears over KES 25,000`,
        detail: `Combined balance ${formatKES(totalHigh)} requiring follow-up`,
        route: '/finance',
      });
    }

    // 3. Low kitchen stock
    const lowKitchen = state.kitchenStock.filter((k) => k.quantity <= k.reorderLevel);
    if (lowKitchen.length > 0) {
      list.push({
        id: 'al-kitchen',
        urgency: 'medium',
        domain: 'kitchen',
        title: `${lowKitchen.length} kitchen stock items running low`,
        detail: lowKitchen.map((i) => `${i.name} (${i.quantity} ${i.unit})`).join(', '),
        route: '/kitchen',
      });
    }

    // 4. Overdue library loans
    const overdueLoans = state.libraryLoans.filter((l) => l.status === 'Overdue');
    if (overdueLoans.length > 0) {
      list.push({
        id: 'al-lib',
        urgency: 'medium',
        domain: 'library',
        title: `${overdueLoans.length} overdue library loans`,
        detail: overdueLoans.map((l) => `${l.studentName} (${l.bookTitle})`).join(' · '),
        route: '/library',
      });
    }

    // 5. Missing exam marks
    const missingMarks = state.examMarks.filter((m) => m.score === null);
    if (missingMarks.length > 0) {
      list.push({
        id: 'al-exams',
        urgency: 'medium',
        domain: 'exams',
        title: `${missingMarks.length} missing exam marks`,
        detail: `Grade 4 Yellow English scores pending submission`,
        route: '/exams',
      });
    }

    // 6. Uniform sizes running out
    const lowUniform = state.uniformItems.filter((u) => u.quantity <= 5);
    if (lowUniform.length > 0) {
      list.push({
        id: 'al-uniform',
        urgency: 'low',
        domain: 'uniform',
        title: `${lowUniform.length} uniform sizes running out`,
        detail: lowUniform.map((u) => `${u.name} sz ${u.size} (${u.quantity})`).join(', '),
        route: '/uniform',
      });
    }

    // 7. Unmatched M-Pesa payments
    const unmatched = state.payments.filter((p) => p.status === 'Unmatched');
    if (unmatched.length > 0) {
      list.push({
        id: 'al-unmatched',
        urgency: 'high',
        domain: 'finance',
        title: `${unmatched.length} unmatched M-Pesa Paybill payments`,
        detail: `Total ${formatKES(unmatched.reduce((a, p) => a + p.amountKES, 0))} awaiting reconciliation`,
        route: '/finance',
      });
    }

    const rank = { high: 0, medium: 1, low: 2 };
    return list.sort((a, b) => rank[a.urgency] - rank[b.urgency]);
  }, [state]);

  return React.createElement(
    SchoolContext.Provider,
    {
      value: {
        state,
        role,
        setRole,
        isOffline,
        setIsOffline,
        pendingSyncCount,
        syncDomain,
        syncAll,
        resetDemoData,
        activeTeacherId,
        demoParentId,
        admitStudent,
        updateStudentStatus,
        updateStreamCapacity,
        updateKemisRecord,
        submitClassRegister,
        updateSameDayRegister,
        adminCorrectRegister,
        matchPayment,
        sendStkPushMock,
        addExpense,
        decideApproval,
        updateTeacherAttendance,
        decideLeave,
        requestLeave,
        addTripLog,
        updateBusExpiry,
        sendSms,
        logMealCount,
        adjustKitchenStock,
        recordFixtureResult,
        addFixture,
        issueUniform,
        restockUniform,
        issueTextbook,
        returnTextbook,
        borrowLibraryBook,
        returnLibraryBook,
        updateExamMark,
        getAlerts,
      },
    },
    children,
  );
};

export function useSchool(): SchoolContextValue {
  const ctx = useContext(SchoolContext);
  if (!ctx) throw new Error('useSchool must be used within SchoolProvider');
  return ctx;
}
