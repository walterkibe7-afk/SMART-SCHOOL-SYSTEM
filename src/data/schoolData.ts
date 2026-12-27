import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';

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
  Teacher: ['/registration', '/students', '/exams', '/teachers'],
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

export type RecordKey =
  | 'teachers' | 'timetable' | 'guardians' | 'buses' | 'routes' | 'suppliers' | 'kitchenStock'
  | 'sportsTeams' | 'sportsEquipment' | 'uniformItems' | 'textbooks' | 'libraryBooks' | 'examEvents' | 'notices';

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
  // Who is using the app until real login exists ('' when no such record yet)
  activeTeacherId: string;
  setActiveTeacherId: (id: string) => void;
  demoParentId: string;
  setDemoParentId: (id: string) => void;
  userName: string;
  canAccessClass: (grade: GradeLevel, stream: StreamName) => boolean;
  addRecord: <K extends RecordKey>(key: K, record: Omit<SchoolState[K][number], 'id'>, domain: string, label: string) => void;
  saveMenuDay: (menu: MenuDay) => void;
  assignStudent: (studentId: string, patch: { guardianId?: string; transportRouteId?: string | null }) => void;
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
  }) => { ok: boolean; savedOffline: boolean; id: string; error?: string };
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

// Name of the selected teacher or parent, so audit entries and SMS show who acted
const sessionNames: Partial<Record<UserRole, string>> = {};
const nameFor = (role: UserRole) => sessionNames[role] ?? ROLE_USER_NAME[role];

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

  const [teacherChoice, setActiveTeacherId] = useState('');
  const [parentChoice, setDemoParentId] = useState('');
  const activeTeacher = state.teachers.find((t) => t.id === teacherChoice) ?? state.teachers[0];
  const activeParent = state.guardians.find((g) => g.id === parentChoice) ?? state.guardians[0];
  const activeTeacherId = activeTeacher?.id ?? '';
  const demoParentId = activeParent?.id ?? '';

  sessionNames.Teacher = activeTeacher ? `${activeTeacher.name} (Teacher)` : 'Teacher';
  sessionNames.Parent = activeParent?.name ?? 'Parent';
  const userName = nameFor(role);

  // A teacher only reaches their assigned classes; with no teacher record, none
  const canAccessClass = useCallback(
    (grade: GradeLevel, stream: StreamName) =>
      role !== 'Teacher' ||
      Boolean(activeTeacher?.assignedClasses.some((c) => c.grade === grade && c.stream === stream)),
    [role, activeTeacher],
  );

  // Loans past their due date show as overdue
  const today = getTodayISO();
  const viewState = useMemo<SchoolState>(
    () => ({
      ...state,
      libraryLoans: state.libraryLoans.map((l) =>
        l.status === 'Borrowed' && l.dueDate < today ? { ...l, status: 'Overdue' } : l,
      ),
    }),
    [state, today],
  );

  const addRecord = useCallback(
    <K extends RecordKey>(key: K, record: Omit<SchoolState[K][number], 'id'>, domain: string, label: string) => {
      const id = `${key}-${Date.now()}`;
      setState((prev) => {
        const next = {
          ...prev,
          [key]: [...(prev[key] as unknown[]), { ...record, id }],
          auditLogs: [makeAudit(role, domain, 'Record Added', label), ...prev.auditLogs],
        } as SchoolState;
        // Keep both sides of a link in step
        if (key === 'guardians') {
          const ids = (record as unknown as Guardian).studentIds;
          next.students = next.students.map((s) => (ids.includes(s.id) ? { ...s, guardianId: id } : s));
          next.guardians = next.guardians.map((g) =>
            g.id === id ? g : { ...g, studentIds: g.studentIds.filter((x) => !ids.includes(x)) },
          );
        }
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
    [role],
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
    (studentId: string, patch: { guardianId?: string; transportRouteId?: string | null }) => {
      setState((prev) => ({
        ...prev,
        students: prev.students.map((s) => (s.id === studentId ? { ...s, ...patch } : s)),
        guardians:
          patch.guardianId === undefined
            ? prev.guardians
            : prev.guardians.map((g) => ({
                ...g,
                studentIds:
                  g.id === patch.guardianId
                    ? [...new Set([...g.studentIds, studentId])]
                    : g.studentIds.filter((x) => x !== studentId),
              })),
        auditLogs: [makeAudit(role, 'Students & Parents', 'Student Links Updated', studentId), ...prev.auditLogs],
      }));
    },
    [role],
  );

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
        guardianId: '',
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
      const teacherName = role === 'Admin' ? 'Beatrice Mwangi' : activeTeacher?.name ?? 'Teacher';
      const savedOffline = isOffline;
      const fail = (error: string) => ({ ok: false, error, savedOffline: false, id: '' });
      if (!canAccessClass(params.grade, params.stream)) return fail('This class is not assigned to you.');
      if (params.entries.length === 0) return fail('This class has no active pupils.');
      const taken = state.registerSubmissions.some(
        (r) => r.date === params.date && r.lesson === params.lesson && r.grade === params.grade && r.stream === params.stream,
      );
      if (taken) return fail('A register for this class and lesson is already submitted. Edit it below.');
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
    [state.registerSubmissions, activeTeacher, activeTeacherId, canAccessClass, isOffline, role],
  );

  const updateSameDayRegister = useCallback(
    (submissionId: string, entries: RegisterEntry[]) => {
      const target = state.registerSubmissions.find((r) => r.id === submissionId);
      if (!target) return { ok: false, error: 'Register not found.' };
      if (target.date !== getTodayISO() && role !== 'Admin') {
        return { ok: false, error: 'Teachers can only edit registers on the same day.' };
      }
      if (!canAccessClass(target.grade, target.stream)) {
        return { ok: false, error: 'This class is not assigned to you.' };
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
    [state.registerSubmissions, role, isOffline, canAccessClass],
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

  return React.createElement(
    SchoolContext.Provider,
    {
      value: {
        state: viewState,
        role,
        setRole,
        isOffline,
        setIsOffline,
        pendingSyncCount,
        syncDomain,
        syncAll,
        resetDemoData,
        activeTeacherId,
        setActiveTeacherId,
        demoParentId,
        setDemoParentId,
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
