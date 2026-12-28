import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { api, useAuth } from '../auth';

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
  /** The first of guardianIds: what the screens show. */
  guardianId: string;
  guardianIds: string[];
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
  /** The teacher in charge of the class, or empty. */
  classTeacherId: string;
  classTeacherName: string;
  room: string;
}

/** Who teaches a subject in a class. */
export interface ClassSubject {
  id: string;
  grade: GradeLevel;
  stream: StreamName;
  subject: string;
  teacherId: string;
  teacherName: string;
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
  studentId: string;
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
  subject: string;
  period: string;
  /** What the teacher wrote about the lesson. Staff only. */
  note: string;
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
  expenseId?: string;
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
  attendanceToday: 'Present' | 'Absent' | 'On Leave' | 'Late';
  leaveStatus: 'None' | 'Pending' | 'Approved';
}

export interface TimetableSlot {
  id: string;
  day: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday';
  period: string;
  subject: string;
  teacherId: string;
  teacherName: string;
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
    '/accounts',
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
  Teacher: ['/portal', '/exams'],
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
  Teacher: '/portal',
  Bursar: '/finance',
  'Exams officer': '/exams',
  'Transport officer': '/transport',
  'Kitchen manager': '/kitchen',
  'Sports master': '/sports',
  'Store keeper': '/uniform',
  Librarian: '/library',
  Parent: '/parent',
};

// ============================================================================
// 4. STARTING STATE (no sample records)
// ============================================================================

const CURRENT_YEAR = 2026;
const CURRENT_TERM = 'Term 3';

const STREAM_CONFIG: { grade: GradeLevel; stream: StreamName; capacity: number; room: string }[] = [
  { grade: 1, stream: 'Blue', capacity: 15, room: 'Block A · 101' },
  { grade: 1, stream: 'Yellow', capacity: 15, room: 'Block A · 102' },
  { grade: 2, stream: 'Blue', capacity: 10, room: 'Block A · 201' },
  { grade: 2, stream: 'Yellow', capacity: 10, room: 'Block A · 202' },
  { grade: 3, stream: 'Blue', capacity: 15, room: 'Block B · 101' },
  { grade: 3, stream: 'Yellow', capacity: 15, room: 'Block B · 102' },
  { grade: 4, stream: 'Blue', capacity: 15, room: 'Block B · 201' },
  { grade: 4, stream: 'Yellow', capacity: 15, room: 'Block B · 202' },
  { grade: 5, stream: 'Blue', capacity: 15, room: 'Block C · 101' },
  { grade: 5, stream: 'Yellow', capacity: 15, room: 'Block C · 102' },
  { grade: 6, stream: 'Blue', capacity: 12, room: 'Block C · 201' },
  { grade: 6, stream: 'Yellow', capacity: 12, room: 'Block C · 202' },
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
  // No sample records: only the class streams and fee amounts the app needs.
  const streams: StreamConfig[] = STREAM_CONFIG.map((s) => ({
    id: `g${s.grade}-${s.stream.toLowerCase()}`,
    grade: s.grade,
    stream: s.stream,
    capacity: s.capacity,
    classTeacherId: '',
    classTeacherName: '',
    room: s.room,
  }));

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
    students: [] as Student[],
    streams,
    guardians: [] as Guardian[],
    teachers: [] as Teacher[],
    timetable: [] as TimetableSlot[],
    classSubjects: [] as ClassSubject[],
    leaveRequests: [] as LeaveRequest[],
    buses: [] as Bus[],
    routes: [] as TransportRoute[],
    tripLogs: [] as TripLog[],
    feeStructures,
    invoices: [] as FeeInvoice[],
    payments: [] as MpesaPayment[],
    expenses: [] as ExpenseRecord[],
    approvals: [] as ApprovalItem[],
    smsLogs: [] as SmsMessage[],
    notices: [] as SchoolNotice[],
    weeklyMenu: [] as MenuDay[],
    mealCounts: [] as MealCountLog[],
    suppliers: [] as Supplier[],
    kitchenStock: [] as KitchenStockItem[],
    sportsTeams: [] as SportsTeam[],
    sportsFixtures: [] as SportsFixture[],
    sportsEquipment: [] as SportsEquipment[],
    uniformItems: [] as UniformItem[],
    uniformIssues: [] as UniformIssue[],
    textbooks: [] as TextbookItem[],
    textbookIssues: [] as TextbookIssue[],
    libraryBooks: [] as LibraryBook[],
    libraryLoans: [] as LibraryLoan[],
    examEvents: [] as ExamEvent[],
    examMarks: [] as ExamMark[],
    registerSubmissions: [] as RegisterSubmission[],
    auditLogs: [] as AuditLogEntry[],
    lastSynced,
    nextAdmSeq: 1,
  };
}

export type SchoolState = ReturnType<typeof buildSeedState>;

const STORAGE_KEY = 'mlimani_ridge_sms_v2';

// These live in the database. They are never written to the browser.
const SERVER_KEYS = [
  'students', 'guardians', 'teachers', 'timetable', 'streams', 'classSubjects', 'leaveRequests', 'registerSubmissions',
] as const;

type ServerRecords = Pick<SchoolState, (typeof SERVER_KEYS)[number]>;

interface ServerData extends ServerRecords {
  today: string;
  /** The school's time of day when this was read, as HH:MM:SS. */
  time: string;
  teacherId: string | null;
  guardianId: string | null;
  auditLogs: AuditLogEntry[];
}

function browserOnly(state: Partial<SchoolState>) {
  const copy: Record<string, unknown> = { ...state };
  SERVER_KEYS.forEach((key) => delete copy[key]);
  return copy as Partial<SchoolState>;
}

export type Outcome = { ok: boolean; error?: string };

// ============================================================================
// 5. REACT CONTEXT & STATE MUTATIONS
// ============================================================================

export interface AdmitStudentPayload {
  name: string;
  gender: 'M' | 'F';
  grade: GradeLevel;
  passedInterview: boolean;
  forcedStream?: StreamName;
  overrideOverflow?: boolean;
}

export interface AdmitStudentResult {
  ok: boolean;
  student?: { name: string; admissionNumber: string; grade: GradeLevel; stream: StreamName };
  error?: string;
}

export type RecordKey =
  | 'teachers' | 'timetable' | 'guardians' | 'buses' | 'routes' | 'suppliers' | 'kitchenStock'
  | 'sportsTeams' | 'sportsEquipment' | 'uniformItems' | 'textbooks' | 'libraryBooks' | 'examEvents' | 'notices';

export interface SchoolContextValue {
  state: SchoolState;
  role: UserRole;
  isOffline: boolean;
  setIsOffline: (offline: boolean) => void;
  pendingSyncCount: number;
  syncDomain: (domain: DomainKey) => void;
  syncAll: () => void;
  resetDemoData: () => void;
  /** The school's date, from the server. */
  today: string;
  /** The school's time of day as HH:MM, counted on from the server's: the device's clock is never read. */
  schoolTime: string;
  /** The teacher record of the signed-in teacher, or empty. */
  activeTeacherId: string;
  /** The guardian record of the signed-in parent, or empty. */
  parentId: string;
  userName: string;
  canAccessClass: (grade: GradeLevel, stream: StreamName) => boolean;
  addRecord: <K extends RecordKey>(key: K, record: Omit<SchoolState[K][number], 'id'>, domain: string, label: string) => Promise<string | void>;
  saveMenuDay: (menu: MenuDay) => void;
  assignStudent: (studentId: string, patch: { guardianIds?: string[]; transportRouteId?: string | null }) => void;
  // Registration
  admitStudent: (payload: AdmitStudentPayload) => Promise<AdmitStudentResult>;
  updateStudentStatus: (admissionNumber: string, status: StudentStatus) => void;
  updateStreamCapacity: (grade: GradeLevel, stream: StreamName, newCapacity: number) => void;
  updateKemisRecord: (admissionNumber: string, patch: Partial<Omit<KemisRecord, 'admissionNumber'>>) => void;
  /** Ticked pupils are present, late ones late, and the rest absent. */
  submitClassRegister: (lessonId: string, present: string[], late: string[], note: string) => Promise<Outcome>;
  /** A reason is needed once the day of the register has passed. */
  changeRegister: (id: string, entries: RegisterEntry[], reason: string, note: string) => Promise<Outcome>;
  // Finance
  matchPayment: (paymentId: string, admissionNumber: string) => void;
  sendStkPushMock: (admissionNumber: string, phone: string, amountKES: number) => MpesaPayment;
  addExpense: (expense: Omit<ExpenseRecord, 'id' | 'status'>) => void;
  // Approvals
  decideApproval: (approvalId: string, decision: 'Approved' | 'Rejected', note?: string) => void;
  // Teachers
  /** An empty teacher leaves the class without one. */
  setClassTeacher: (streamId: string, teacherId: string) => Promise<Outcome>;
  /** Also moves the subject's lessons to the teacher. An empty teacher removes the subject. */
  setSubjectTeacher: (streamId: string, subject: string, teacherId: string) => Promise<Outcome>;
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

// Name of the selected teacher or parent, so audit entries and SMS show who acted
const sessionNames: Partial<Record<UserRole, string>> = {};
const nameFor = (role: UserRole) => sessionNames[role] ?? role;

function makeAudit(role: UserRole, domain: string, action: string, detail: string): AuditLogEntry {
  return {
    id: `au-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    actor: nameFor(role),
    role,
    domain,
    action,
    detail,
  };
}

function applyFee(prev: SchoolState, studentId: string, amountKES: number): SchoolState {
  const student = prev.students.find((s) => s.id === studentId);
  if (!student) return prev;
  const paid = student.feePaidKES + amountKES;
  const balance = Math.max(0, student.termFeeKES - paid);
  return {
    ...prev,
    students: prev.students.map((s) =>
      s.id === studentId ? { ...s, feePaidKES: paid, feeBalanceKES: balance } : s,
    ),
    invoices: prev.invoices.map((inv) =>
      inv.studentId === studentId ? { ...inv, paidKES: paid, status: balance === 0 ? 'Paid' : 'Partial' } : inv,
    ),
  };
}

export const SchoolProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<SchoolState>(() => {
    const fresh = buildSeedState();
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return { ...fresh, ...browserOnly(JSON.parse(saved) as SchoolState) };
    } catch {
      // ignore corrupted storage
    }
    return fresh;
  });

  const { account } = useAuth();
  const role = account.role;
  const [isOffline, setIsOffline] = useState<boolean>(false);

  const [server, setServer] = useState<ServerData | null>(null);
  const readAt = useRef(0);
  const [loadError, setLoadError] = useState('');

  const reload = useCallback(async () => {
    try {
      const data = await api<ServerData>('/api/school');
      const records = Object.fromEntries(SERVER_KEYS.map((key) => [key, data[key]])) as ServerRecords;
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        ...records,
        lastSynced: { ...prev.lastSynced, registration: now, students: now, teachers: now, parent: now },
      }));
      readAt.current = performance.now();
      setServer(data);
      setLoadError('');
    } catch (problem) {
      setLoadError(problem instanceof Error ? problem.message : String(problem));
    }
  }, []);

  useEffect(() => {
    void reload();
    window.addEventListener('focus', reload);
    return () => window.removeEventListener('focus', reload);
  }, [reload]);

  /** Sends a change to the server, then reads back what is now true. */
  const send = useCallback(
    async (path: string, method: string, body: unknown): Promise<Outcome> => {
      try {
        await api(path, method, body);
        return { ok: true };
      } catch (problem) {
        return { ok: false, error: problem instanceof Error ? problem.message : String(problem) };
      } finally {
        await reload();
      }
    },
    [reload],
  );
  /** For buttons with nowhere of their own to show a failure. */
  const sendOrWarn = useCallback(
    (path: string, method: string, body: unknown) =>
      void send(path, method, body).then((res) => res.ok || window.alert(res.error)),
    [send],
  );

  const activeTeacher = state.teachers.find((t) => t.id === server?.teacherId);
  const activeTeacherId = activeTeacher?.id ?? '';
  const parentId = server?.guardianId ?? '';
  const today = server?.today ?? getTodayISO();

  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const tick = () => setElapsed(performance.now() - readAt.current);
    tick();
    const timer = window.setInterval(tick, 5000);
    return () => window.clearInterval(timer);
  }, [server]);
  const [hours = 0, minutes = 0, seconds = 0] = (server?.time ?? '').split(':').map(Number);
  const clock = hours * 3600 + minutes * 60 + seconds + Math.floor(elapsed / 1000);
  const schoolTime = [clock / 3600, (clock / 60) % 60]
    .map((part) => String(Math.floor(part)).padStart(2, '0'))
    .join(':');

  const userName = `${account.name} (${role})`;
  sessionNames[role] = userName;

  // A teacher reaches the class they are in charge of and those they teach
  const canAccessClass = useCallback(
    (grade: GradeLevel, stream: StreamName) =>
      role !== 'Teacher' ||
      (activeTeacherId !== '' &&
        (state.streams.some((s) => s.classTeacherId === activeTeacherId && s.grade === grade && s.stream === stream) ||
          [...state.classSubjects, ...state.timetable].some(
            (x) => x.teacherId === activeTeacherId && x.grade === grade && x.stream === stream,
          ))),
    [role, activeTeacherId, state.streams, state.classSubjects, state.timetable],
  );

  // Loans past their due date show as overdue
  const viewState = useMemo<SchoolState>(
    () => ({
      ...state,
      libraryLoans: state.libraryLoans.map((l) =>
        l.status === 'Borrowed' && l.dueDate < today ? { ...l, status: 'Overdue' } : l,
      ),
      auditLogs: [...(server?.auditLogs ?? []), ...state.auditLogs].sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
    }),
    [state, today, server],
  );

  const addRecord = useCallback(
    async <K extends RecordKey>(key: K, record: Omit<SchoolState[K][number], 'id'>, domain: string, label: string) => {
      if (key === 'guardians' || key === 'teachers' || key === 'timetable') {
        const res = await send(`/api/${key}`, 'POST', record);
        return res.ok ? undefined : res.error;
      }
      const id = `${key}-${Date.now()}`;
      setState((prev) => {
        const next = {
          ...prev,
          [key]: [...(prev[key] as unknown[]), { ...record, id }],
          auditLogs: [makeAudit(role, domain, 'Record Added', label), ...prev.auditLogs],
        } as SchoolState;
        // Keep both sides of a link in step
        if (key === 'routes') {
          const { assignedBusId } = record as unknown as TransportRoute;
          next.buses = next.buses.map((b) => (b.id === assignedBusId ? { ...b, routeId: id } : b));
        }
        if (key === 'buses') {
          const { routeId } = record as unknown as Bus;
          next.routes = next.routes.map((r) => (r.id === routeId ? { ...r, assignedBusId: id } : r));
        }
        return next;
      });
    },
    [role, send],
  );

  const saveMenuDay = useCallback(
    (menu: MenuDay) => {
      const order = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
      setState((prev) => ({
        ...prev,
        weeklyMenu: [...prev.weeklyMenu.filter((m) => m.day !== menu.day), menu].sort(
          (a, b) => order.indexOf(a.day) - order.indexOf(b.day),
        ),
        auditLogs: [makeAudit(role, 'Kitchen', 'Menu Saved', menu.day), ...prev.auditLogs],
      }));
    },
    [role],
  );

  const assignStudent = useCallback(
    (studentId: string, patch: { guardianIds?: string[]; transportRouteId?: string | null }) =>
      sendOrWarn(`/api/students/${studentId}`, 'PATCH', patch),
    [sendOrWarn],
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(browserOnly(state)));
    } catch {
      // storage full or blocked
    }
  }, [state]);

  const pendingSyncCount = state.smsLogs.filter((m) => m.status === 'Queued offline').length;

  const syncDomain = useCallback((domain: DomainKey) => {
    void reload();
    setState((prev) => ({ ...prev, lastSynced: { ...prev.lastSynced, [domain]: new Date().toISOString() } }));
  }, [reload]);

  const syncAll = useCallback(() => void reload(), [reload]);

  // Clears only what is still kept in this browser.
  const resetDemoData = useCallback(() => {
    setState(buildSeedState());
    void reload();
  }, [reload]);

  const admitStudent = useCallback(
    async (payload: AdmitStudentPayload): Promise<AdmitStudentResult> => {
      try {
        const student = await api<NonNullable<AdmitStudentResult['student']> & { id: string }>('/api/students', 'POST', {
          ...payload,
          forcedStream: payload.overrideOverflow ? payload.forcedStream : undefined,
        });
        // Invoices are still kept in the browser until finance moves over.
        const fee = GRADE_TERM_FEES[student.grade];
        setState((prev) => ({
          ...prev,
          invoices: [
            {
              id: `inv-${student.id}`,
              invoiceNumber: `INV-26-${student.admissionNumber.slice(-3)}`,
              studentId: student.id,
              admissionNumber: student.admissionNumber,
              studentName: student.name,
              grade: student.grade,
              term: `${CURRENT_TERM} ${CURRENT_YEAR}`,
              totalKES: fee,
              paidKES: 0,
              dueDate: addDaysISO(getTodayISO(), 21),
              status: 'Partial',
            },
            ...prev.invoices,
          ],
        }));
        await reload();
        return { ok: true, student };
      } catch (problem) {
        return { ok: false, error: problem instanceof Error ? problem.message : String(problem) };
      }
    },
    [reload],
  );

  const changeStudent = useCallback(
    (admissionNumber: string, patch: object) => {
      const student = state.students.find((s) => s.admissionNumber === admissionNumber);
      if (student) sendOrWarn(`/api/students/${student.id}`, 'PATCH', patch);
    },
    [state.students, sendOrWarn],
  );

  const updateStudentStatus = useCallback(
    (admissionNumber: string, status: StudentStatus) => changeStudent(admissionNumber, { status }),
    [changeStudent],
  );

  const updateStreamCapacity = useCallback(
    (grade: GradeLevel, stream: StreamName, newCapacity: number) => {
      const found = state.streams.find((s) => s.grade === grade && s.stream === stream);
      if (found) sendOrWarn(`/api/streams/${found.id}`, 'PATCH', { capacity: Math.max(1, newCapacity) });
    },
    [state.streams, sendOrWarn],
  );

  const updateKemisRecord = useCallback(
    (admissionNumber: string, patch: Partial<Omit<KemisRecord, 'admissionNumber'>>) => {
      const student = state.students.find((s) => s.admissionNumber === admissionNumber);
      if (student) changeStudent(admissionNumber, { kemis: { ...student.kemis, ...patch } });
    },
    [state.students, changeStudent],
  );

  const submitClassRegister = useCallback(
    (lessonId: string, present: string[], late: string[], note: string) =>
      send('/api/registers', 'POST', { lessonId, present, late, note }),
    [send],
  );

  const changeRegister = useCallback(
    (id: string, entries: RegisterEntry[], reason: string, note: string) =>
      send(`/api/registers/${id}`, 'PUT', {
        marks: Object.fromEntries(entries.map((e) => [e.studentId, e.status])),
        reason,
        note,
      }),
    [send],
  );

  // Finance
  const matchPayment = useCallback(
    (paymentId: string, admissionNumber: string) => {
      const paid = state.payments.find((p) => p.id === paymentId);
      const owner = state.students.find((s) => s.admissionNumber === admissionNumber);
      if (paid && owner) sendOrWarn(`/api/students/${owner.id}/payments`, 'POST', { amount: paid.amountKES });
      setState((prev) => {
        const payment = prev.payments.find((p) => p.id === paymentId);
        const student = prev.students.find((s) => s.admissionNumber === admissionNumber);
        if (!payment || !student) return prev;
        return {
          ...applyFee(prev, student.id, payment.amountKES),
          payments: prev.payments.map((p) =>
            p.id === paymentId
              ? { ...p, matchedStudentId: student.id, accountNumber: student.admissionNumber, status: 'Matched' }
              : p,
          ),
          auditLogs: [
            makeAudit(role, 'Finance', 'Unmatched Payment Reconciled', `${payment.receiptCode} (${formatKES(payment.amountKES)}) matched to ${student.name} (${admissionNumber}).`),
            ...prev.auditLogs,
          ],
        };
      });
    },
    [role, state.payments, state.students, sendOrWarn],
  );

  const sendStkPushMock = useCallback(
    (admissionNumber: string, phone: string, amountKES: number): MpesaPayment => {
      const code = `UKR${Math.floor(1000 + Math.random() * 8999)}X${String.fromCharCode(65 + Math.floor(Math.random() * 25))}`;
      const student = state.students.find((s) => s.admissionNumber === admissionNumber);
      if (student) sendOrWarn(`/api/students/${student.id}/payments`, 'POST', { amount: amountKES });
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
        return {
          ...(student ? applyFee(prev, student.id, amountKES) : prev),
          payments: [payment, ...prev.payments],
          auditLogs: [
            makeAudit(role, 'Finance', 'STK Push Completed (Mock)', `${formatKES(amountKES)} from ${phone} for ${admissionNumber} (${code}).`),
            ...prev.auditLogs,
          ],
        };
      });
      return payment;
    },
    [state.students, role, sendOrWarn],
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
                expenseId: newExp.id,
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
            (item.expenseId ? e.id === item.expenseId : e.title === item.title) && e.status === 'Pending approval'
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
    (teacherId: string, status: Teacher['attendanceToday']) =>
      sendOrWarn(`/api/teachers/${teacherId}/attendance`, 'PUT', { status }),
    [sendOrWarn],
  );

  const setClassTeacher = useCallback(
    (streamId: string, teacherId: string) => send(`/api/streams/${streamId}/class-teacher`, 'PUT', { teacherId }),
    [send],
  );

  const setSubjectTeacher = useCallback(
    (streamId: string, subject: string, teacherId: string) =>
      send(`/api/streams/${streamId}/subjects`, 'PUT', { subject, teacherId }),
    [send],
  );

  const decideLeave = useCallback(
    (leaveId: string, status: 'Approved' | 'Rejected') => sendOrWarn(`/api/leave/${leaveId}`, 'PATCH', { status }),
    [sendOrWarn],
  );

  const requestLeave = useCallback(
    (leave: Omit<LeaveRequest, 'id' | 'status'>) => sendOrWarn('/api/leave', 'POST', leave),
    [sendOrWarn],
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
            sentBy: nameFor(role),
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
      const pupil = state.students.find((s) => s.id === studentId);
      if (!pupil || !canAccessClass(pupil.grade, pupil.stream)) return;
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
          auditLogs: [
            makeAudit(role, 'Exams', 'Mark Entered', `${stu.name} · ${subject}: ${score === null ? 'Cleared' : score}.`),
            ...prev.auditLogs,
          ],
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
    [role, state.students, canAccessClass],
  );

  // Alerts sorted by urgency
  const getAlerts = useCallback((): AlertItem[] => {
    const list: AlertItem[] = [];
    const state = viewState;

    // 0. Classes nobody is in charge of
    const unled = state.streams.filter((s) => !s.classTeacherId);
    if (unled.length > 0) {
      list.push({
        id: 'al-class-teacher',
        urgency: 'medium',
        domain: 'teachers',
        title: `${unled.length} classes without a class teacher`,
        detail: unled.map((s) => `Grade ${s.grade} ${s.stream}`).join(', '),
        route: '/teachers',
      });
    }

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
        detail: 'Scores pending submission',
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
  }, [viewState]);

  // Screens wait for the database, so they never show an empty school by mistake.
  if (!server) {
    return React.createElement(
      'div',
      { className: 'min-h-screen flex flex-col items-center justify-center gap-3 p-4 text-sm text-slate-600' },
      React.createElement('p', null, loadError || 'Loading school records…'),
      loadError &&
        React.createElement('button', { type: 'button', className: 'underline font-medium', onClick: () => void reload() }, 'Try again'),
    );
  }

  return React.createElement(
    SchoolContext.Provider,
    {
      value: {
        state: viewState,
        role,
        isOffline,
        setIsOffline,
        pendingSyncCount,
        syncDomain,
        syncAll,
        resetDemoData,
        today,
        schoolTime,
        activeTeacherId,
        parentId,
        userName,
        canAccessClass,
        addRecord,
        saveMenuDay,
        assignStudent,
        admitStudent,
        updateStudentStatus,
        updateStreamCapacity,
        updateKemisRecord,
        submitClassRegister,
        changeRegister,
        matchPayment,
        sendStkPushMock,
        addExpense,
        decideApproval,
        setClassTeacher,
        setSubjectTeacher,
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
