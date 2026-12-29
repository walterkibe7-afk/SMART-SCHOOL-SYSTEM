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
  | 'Parent'
  | 'Driver';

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
  'Driver',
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
  stopId: string | null;
  /** Null when it is the same as the morning's. */
  eveningStopId: string | null;
  boardingStatus: 'Day' | 'Lunch Program';
  healthNote: string;
  disciplineNote: string;
  feeBalanceKES: number;
  termFeeKES: number;
  /** This term's bus charge, apart from the term fee. */
  transportFeeKES: number;
  /** Null when none is recorded, or this role may not see it. */
  home: MapPlace | null;
  feePaidKES: number;
  /** Owed from earlier terms, or below zero if overpaid. */
  broughtForwardKES: number;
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
  createdAt: string; // ISO
  sentBy: string;
  /** No SMS provider is connected yet, so messages are only written down. */
  status: 'Not sent';
}

export interface SchoolNotice {
  id: string;
  titleEn: string;
  bodyEn: string;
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
  tuitionKES: number;
  mealsKES: number;
  activityKES: number;
  booksLevyKES: number;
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
  accountNumber: string; // Admission number or mistaken text
  payerName: string;
  payerPhone: string;
  amountKES: number;
  paidAt: string; // ISO
  matchedStudentId: string | null;
  status: 'Matched' | 'Unmatched';
  method: 'M-Pesa Paybill' | 'Bank Transfer' | 'Cash';
}

export interface ExpenseRecord {
  id: string;
  title: string;
  category: 'Kitchen' | 'Transport' | 'Stationery' | 'Maintenance' | 'Utilities' | 'Sports';
  vendor: string;
  amountKES: number;
  date: string; // YYYY-MM-DD
  requestedBy: string;
  createdAt: string; // ISO
  /** Set once an Admin has approved or rejected it. */
  decided?: boolean;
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
export interface MapPlace {
  lat: number;
  lng: number;
  landmark: string;
}

/** A fixed place where a route's bus stops. */
export interface RouteStop {
  id: string;
  name: string;
  /** Null until the transport office adds the pin. */
  lat: number | null;
  lng: number | null;
  /** One family's own gate, which other parents never get. */
  private: boolean;
}

/** A parent asking for a stop, for one child or several together. */
export interface TransportRequest {
  id: string;
  studentIds: string[];
  routeId: string;
  /** Null once the stop has been removed. */
  stopId: string | null;
  /** Null when it is the same as the morning's. */
  eveningStopId: string | null;
  /** Where the parent asked to be picked up. */
  pickup: MapPlace | null;
  /** Brothers and sisters outside the request who ride another route. */
  apart: string[];
  status: 'Pending' | 'Approved' | 'Declined' | 'Cancelled';
  reason: string;
  requestedBy: string;
  requestedAt: string; // ISO
}

/** A stop as the maps draw it, if it has a pin. */
export const pinOf = (stop: RouteStop) =>
  stop.lat !== null && stop.lng !== null ? { place: { lat: stop.lat, lng: stop.lng }, name: stop.name } : null;

/** Where the bus meets a pupil on this trip, if that is known. */
export function stopOf(student: Student | undefined, routes: TransportRoute[], shift: BusTrip['shift']): RouteStop | undefined {
  const id = (shift === 'Evening' && student?.eveningStopId) || student?.stopId;
  return routes.flatMap((r) => r.stops).find((s) => s.id === id);
}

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
  /** In the order they were added. */
  stops: RouteStop[];
  /** Only sent when adding a route. */
  stopNames?: string[];
  morningDeparture: string; // HH:mm EAT
  eveningDeparture: string; // HH:mm EAT
  termFeeKES: number;
  assignedBusId: string;
}

export type RideStatus = 'Waiting' | 'On bus' | 'Dropped off' | 'Not riding';

export interface TripPupil {
  studentId: string;
  studentName: string;
  status: RideStatus;
  boardedAt: string | null; // ISO
  droppedAt: string | null; // ISO
}

export interface BusTrip {
  id: string;
  date: string; // YYYY-MM-DD
  shift: 'Morning' | 'Evening';
  busId: string;
  routeId: string;
  regNumber: string;
  routeName: string;
  driverName: string;
  note: string;
  startedAt: string; // ISO
  endedAt: string | null; // ISO; null while the bus is on the road
  pupils: TripPupil[];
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
export type ExamKind = 'CAT' | 'Exam';

export interface ExamEvent {
  id: string;
  name: string;
  kind: ExamKind;
  subject: string;
  grade: GradeLevel;
  /** Empty when the whole grade sits it. */
  stream: StreamName | '';
  term: string;
  /** Pupils without a mark or an absence, once the paper has started. */
  missing: number;
  /** By the school's clock. */
  started: boolean;
  supervisorId: string;
  supervisorName: string;
  /** Set once the subject teacher has submitted the marks, which locks them. */
  submittedAt: string | null;
  submittedBy: string;
  absentIds: string[];
  year: number;
  /** Whether parents have been given this exam's results for the class. */
  published: boolean;
  date: string; // YYYY-MM-DD
  time: string; // EAT
  venue: string;
  status: 'Scheduled' | 'Marks Missing' | 'Ready to submit' | 'Submitted';
}

/** One CAT or exam of one class, as published. */
export interface Sitting {
  name: string;
  year: number;
  term: string;
  grade: number;
  stream: string;
}

export interface ReportRemark {
  studentId: string;
  year: number;
  term: string;
  body: string;
  writtenBy: string;
}

export interface TermAttendance {
  studentId: string;
  year: number;
  term: string;
  present: number;
  late: number;
  absent: number;
}

export interface CalendarEntry {
  id: string;
  kind: 'Term' | 'Holiday' | 'Exam week' | 'Event';
  title: string;
  starts: string; // YYYY-MM-DD
  ends: string; // YYYY-MM-DD
}

export interface Department {
  id: string;
  name: string;
  subjects: string[];
}

export interface ExamTimetable {
  name: string;
  kind: ExamKind;
  venue: string;
  grades: number[];
  papers: { date: string; time: string; subject: string }[];
}

export interface ExamMark {
  id: string;
  examId: string;
  examName: string;
  kind: ExamKind;
  date: string; // YYYY-MM-DD
  studentId: string;
  admissionNumber: string;
  studentName: string;
  grade: GradeLevel;
  stream: StreamName;
  term: string;
  subject: string;
  score: number;
}

/** From a parent to the class teacher. Nobody else is sent it. */
export interface ParentNote {
  id: string;
  studentId: string;
  studentName: string;
  guardianId: string;
  guardianName: string;
  teacherId: string;
  teacherName: string;
  body: string;
  sentAt: string; // ISO
  readAt: string | null;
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
  Admin: ['/register', 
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
    '/calendar',
  ],
  Registrar: ['/registration', '/students'],
  Teacher: ['/portal', '/register', '/exams', '/calendar'],
  Bursar: ['/finance'],
  'Exams officer': ['/exams', '/registration', '/calendar'],
  'Transport officer': ['/transport'],
  'Kitchen manager': ['/kitchen'],
  'Sports master': ['/sports'],
  'Store keeper': ['/uniform', '/books'],
  Librarian: ['/library'],
  Parent: ['/parent'],
  Driver: ['/drive'],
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
  Driver: '/drive',
};

// ============================================================================
// 4. WHAT THE SERVER SENDS
// ============================================================================

/** Everything the server sends. The browser keeps no records of its own. */
interface ServerRecords {
  feeStructures: FeeStructure[];
  students: Student[];
  streams: StreamConfig[];
  guardians: Guardian[];
  teachers: Teacher[];
  timetable: TimetableSlot[];
  classSubjects: ClassSubject[];
  leaveRequests: LeaveRequest[];
  registerSubmissions: RegisterSubmission[];
  buses: Bus[];
  routes: TransportRoute[];
  trips: BusTrip[];
  transportRequests: TransportRequest[];
  payments: MpesaPayment[];
  expenses: ExpenseRecord[];
  smsLogs: SmsMessage[];
  notices: SchoolNotice[];
  weeklyMenu: MenuDay[];
  mealCounts: MealCountLog[];
  suppliers: Supplier[];
  kitchenStock: KitchenStockItem[];
  sportsTeams: SportsTeam[];
  sportsFixtures: SportsFixture[];
  sportsEquipment: SportsEquipment[];
  uniformItems: UniformItem[];
  uniformIssues: UniformIssue[];
  textbooks: TextbookItem[];
  textbookIssues: TextbookIssue[];
  libraryBooks: LibraryBook[];
  libraryLoans: LibraryLoan[];
  examEvents: ExamEvent[];
  examMarks: ExamMark[];
  reportRemarks: ReportRemark[];
  termAttendance: TermAttendance[];
  calendar: CalendarEntry[];
  departments: Department[];
  parentNotes: ParentNote[];
  auditLogs: AuditLogEntry[];
}

export interface SchoolState extends ServerRecords {
  /** Worked out from each student's fees. */
  invoices: FeeInvoice[];
  /** Worked out from the expenses that needed an Admin. */
  approvals: ApprovalItem[];
}

const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const INVOICE_DAYS = 21;

/** What the screens show: the server's records and what follows from them. */
function toState(data: ServerData, today: string): SchoolState {
  return {
    ...data,
    weeklyMenu: [...data.weeklyMenu].sort((a, b) => WEEK.indexOf(a.day) - WEEK.indexOf(b.day)),
    libraryLoans: data.libraryLoans.map((l) =>
      l.status === 'Borrowed' && l.dueDate < today ? { ...l, status: 'Overdue' } : l,
    ),
    invoices: data.students
      .filter((s) => s.status === 'Active')
      .map((s) => {
        const dueDate = addDaysISO(
          data.termStarted && data.termStarted > s.dateAdmitted ? data.termStarted : s.dateAdmitted, INVOICE_DAYS,
        );
        return {
          id: `inv-${s.id}`,
          invoiceNumber: `INV-${s.admissionNumber.replace(/^MR-/, '')}`,
          studentId: s.id,
          admissionNumber: s.admissionNumber,
          studentName: s.name,
          grade: s.grade,
          term: `${s.term} ${s.year}`,
          totalKES: Math.max(0, s.termFeeKES + s.transportFeeKES + s.broughtForwardKES),
          paidKES: s.feePaidKES,
          dueDate,
          status: s.feeBalanceKES === 0 ? 'Paid' : dueDate < today ? 'Overdue' : 'Partial',
        };
      }),
    approvals: data.expenses
      .filter((e) => e.decided || e.status === 'Pending approval')
      .map((e) => ({
        id: e.id,
        type: 'Expense',
        title: e.title,
        detail: `Over KES 50,000 limit · ${e.vendor}`,
        amountKES: e.amountKES,
        requestedBy: e.requestedBy,
        requestedAt: e.createdAt,
        status: e.status === 'Pending approval' ? 'Pending' : e.status,
      })),
  };
}

// Nothing is saved in the browser. This removes the copy that earlier versions kept there.
localStorage.removeItem('mlimani_ridge_sms_v2');

interface ServerData extends ServerRecords {
  year: number;
  term: string;
  termStarted: string | null;
  today: string;
  /** The school's time of day when this was read, as HH:MM:SS. */
  time: string;
  teacherId: string | null;
  guardianId: string | null;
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
  home: MapPlace | null;
  forcedStream?: StreamName;
  overrideOverflow?: boolean;
}

export interface AdmitStudentResult {
  ok: boolean;
  student?: { name: string; admissionNumber: string; grade: GradeLevel; stream: StreamName };
  error?: string;
}

/** Lists that take a new record as it is. The server adds dates, names and statuses. */
export type RecordKey =
  | 'teachers' | 'timetable' | 'guardians' | 'buses' | 'routes' | 'suppliers' | 'kitchenStock' | 'smsLogs' | 'weeklyMenu'
  | 'mealCounts' | 'expenses' | 'sportsTeams' | 'sportsFixtures' | 'sportsEquipment' | 'uniformItems' | 'textbooks'
  | 'libraryBooks' | 'examEvents' | 'notices';

const OWN_ROUTES: Partial<Record<RecordKey, string>> = {
  teachers: '/api/teachers', timetable: '/api/timetable', guardians: '/api/guardians', examEvents: '/api/exams',
};

export interface StudentPatch {
  /** Takes the brothers and sisters on a bus to the new route too. */
  moveFamily?: boolean;
  guardianIds?: string[];
  transportRouteId?: string | null;
  /** Also puts the pupil on the stop's route. */
  stopId?: string;
  eveningStopId?: string | null;
  /** Admin only, once the pupil is off the bus. */
  removeTransportCharge?: true;
}

export interface NewPayment {
  receiptCode: string;
  accountNumber: string;
  amountKES: number;
  payerName: string;
  payerPhone: string;
  method: MpesaPayment['method'];
}

export interface SchoolContextValue {
  state: SchoolState;
  role: UserRole;
  /** Reads everything from the server again. */
  reload: () => Promise<void>;
  /** When the records were last read. */
  loadedAt: string;
  /** The school's date, from the server. */
  today: string;
  /** The current term, such as Term 3, and its year. */
  term: string;
  year: number;
  /** The school's time of day as HH:MM, counted on from the server's: the device's clock is never read. */
  schoolTime: string;
  /** The teacher record of the signed-in teacher, or empty. */
  activeTeacherId: string;
  /** The guardian record of the signed-in parent, or empty. */
  parentId: string;
  userName: string;
  canAccessClass: (grade: GradeLevel, stream: StreamName) => boolean;
  addRecord: <K extends RecordKey>(key: K, record: Partial<SchoolState[K][number]>) => Promise<string | void>;
  saveMenuDay: (menu: MenuDay) => Promise<string | void>;
  assignStudent: (studentId: string, patch: StudentPatch) => void;
  setHome: (studentId: string, home: MapPlace) => Promise<Outcome>;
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
  setFee: (grade: GradeLevel, fee: Omit<FeeStructure, 'id' | 'grade'> & { applyNow: boolean }) => Promise<Outcome>;
  startTerm: (next: { year: number; term: string }) => Promise<Outcome>;
  matchPayment: (paymentId: string, admissionNumber: string) => void;
  recordPayment: (payment: NewPayment) => Promise<Outcome>;
  addExpense: (expense: Pick<ExpenseRecord, 'title' | 'category' | 'vendor' | 'amountKES'>) => void;
  // Approvals
  decideApproval: (approvalId: string, decision: 'Approved' | 'Rejected') => void;
  // Teachers
  /** An empty teacher leaves the class without one. */
  setClassTeacher: (streamId: string, teacherId: string) => Promise<Outcome>;
  /** Also moves the subject's lessons to the teacher. An empty teacher removes the subject. */
  setSubjectTeacher: (streamId: string, subject: string, teacherId: string) => Promise<Outcome>;
  updateTeacherAttendance: (teacherId: string, status: Teacher['attendanceToday']) => void;
  decideLeave: (leaveId: string, status: 'Approved' | 'Rejected') => void;
  requestLeave: (leave: Omit<LeaveRequest, 'id' | 'status'>) => void;
  // Transport
  startTrip: (busId: string, shift: BusTrip['shift']) => Promise<Outcome>;
  markRide: (tripId: string, studentId: string, status: RideStatus) => void;
  endTrip: (tripId: string, note: string) => Promise<Outcome>;
  requestTransport: (request: Pick<TransportRequest, 'studentIds' | 'stopId' | 'eveningStopId'> & { home?: MapPlace }) => Promise<Outcome>;
  /** No id adds a stop at the end of the route. */
  saveStop: (routeId: string, stopId: string | null, stop: Omit<RouteStop, 'id'>) => Promise<Outcome>;
  removeStop: (stopId: string) => void;
  cancelTransport: (requestId: string) => void;
  /** A parent's one pin, for a child who rides without a pick-up point. */
  pinPickup: (home: MapPlace) => Promise<Outcome>;
  decideTransport: (requestId: string, decision: 'Approved' | 'Declined', reason: string) => Promise<Outcome>;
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
  /** No score clears the mark. */
  updateExamMark: (examId: string, studentId: string, score: number | null) => void;
  addExamTimetable: (timetable: ExamTimetable) => Promise<Outcome>;
  /** An empty teacher leaves the paper without a supervisor. */
  setSupervisor: (examId: string, teacherId: string) => Promise<Outcome>;
  setAbsent: (examId: string, studentId: string, absent: boolean) => Promise<Outcome>;
  submitMarks: (examId: string) => Promise<Outcome>;
  reopenMarks: (examId: string) => Promise<Outcome>;
  publishResults: (sitting: Sitting) => Promise<Outcome>;
  withdrawResults: (sitting: Sitting) => Promise<Outcome>;
  addDepartment: (name: string, subjects: string[]) => Promise<Outcome>;
  removeDepartment: (id: string) => Promise<Outcome>;
  addCalendarEntry: (entry: Omit<CalendarEntry, 'id'>) => Promise<Outcome>;
  removeCalendarEntry: (id: string) => Promise<Outcome>;
  /** The remark for the current term. */
  saveRemark: (studentId: string, body: string) => Promise<Outcome>;
  // Notes from parents
  sendParentNote: (studentId: string, body: string) => Promise<Outcome>;
  readParentNote: (noteId: string) => void;
  // Alerts helper
  getAlerts: () => AlertItem[];
}

const SchoolContext = createContext<SchoolContextValue | null>(null);

export const SchoolProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { account } = useAuth();
  const role = account.role;

  const [server, setServer] = useState<ServerData | null>(null);
  const [loadedAt, setLoadedAt] = useState('');
  const readAt = useRef(0);
  const [loadError, setLoadError] = useState('');

  const latest = useRef(0);
  const reload = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const data = await api<ServerData>('/api/school');
      // A slower, older answer must not replace a newer one.
      if (turn !== latest.current) return;
      readAt.current = performance.now();
      setServer(data);
      setLoadedAt(new Date().toISOString());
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

  const today = server?.today ?? getTodayISO();
  const state = useMemo(() => (server ? toState(server, today) : null), [server, today]);

  const activeTeacher = state?.teachers.find((t) => t.id === server?.teacherId);
  const activeTeacherId = activeTeacher?.id ?? '';
  const parentId = server?.guardianId ?? '';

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

  // A teacher reaches the class they are in charge of and those they teach
  const canAccessClass = useCallback(
    (grade: GradeLevel, stream: StreamName) =>
      role !== 'Teacher' ||
      (activeTeacherId !== '' &&
        state !== null &&
        (state.streams.some((s) => s.classTeacherId === activeTeacherId && s.grade === grade && s.stream === stream) ||
          [...state.classSubjects, ...state.timetable].some(
            (x) => x.teacherId === activeTeacherId && x.grade === grade && x.stream === stream,
          ))),
    [role, activeTeacherId, state],
  );

  const addRecord = useCallback(
    async <K extends RecordKey>(key: K, record: Partial<SchoolState[K][number]>) => {
      const res = await send(OWN_ROUTES[key] ?? `/api/records/${key}`, 'POST', record);
      return res.ok ? undefined : res.error;
    },
    [send],
  );
  /** The one change a list allows. */
  const change = useCallback(
    (list: string, id: string, patch: object) => sendOrWarn(`/api/records/${list}/${id}`, 'PATCH', patch),
    [sendOrWarn],
  );
  const issue = useCallback(
    (list: string, id: string, body: object) => sendOrWarn(`/api/records/${list}/${id}/issue`, 'POST', body),
    [sendOrWarn],
  );

  const saveMenuDay = useCallback((menu: MenuDay) => addRecord('weeklyMenu', menu), [addRecord]);

  const assignStudent = useCallback(
    (studentId: string, patch: StudentPatch) => sendOrWarn(`/api/students/${studentId}`, 'PATCH', patch),
    [sendOrWarn],
  );
  const setHome = useCallback(
    (studentId: string, home: MapPlace) => send(`/api/students/${studentId}`, 'PATCH', { home }),
    [send],
  );

  const admitStudent = useCallback(
    async (payload: AdmitStudentPayload): Promise<AdmitStudentResult> => {
      try {
        const student = await api<NonNullable<AdmitStudentResult['student']> & { id: string }>('/api/students', 'POST', {
          ...payload,
          forcedStream: payload.overrideOverflow ? payload.forcedStream : undefined,
        });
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
      const student = state?.students.find((s) => s.admissionNumber === admissionNumber);
      if (student) sendOrWarn(`/api/students/${student.id}`, 'PATCH', patch);
    },
    [state, sendOrWarn],
  );

  const updateStudentStatus = useCallback(
    (admissionNumber: string, status: StudentStatus) => changeStudent(admissionNumber, { status }),
    [changeStudent],
  );

  const updateStreamCapacity = useCallback(
    (grade: GradeLevel, stream: StreamName, newCapacity: number) => {
      const found = state?.streams.find((s) => s.grade === grade && s.stream === stream);
      if (found) sendOrWarn(`/api/streams/${found.id}`, 'PATCH', { capacity: Math.max(1, newCapacity) });
    },
    [state, sendOrWarn],
  );

  const updateKemisRecord = useCallback(
    (admissionNumber: string, patch: Partial<Omit<KemisRecord, 'admissionNumber'>>) => {
      const student = state?.students.find((s) => s.admissionNumber === admissionNumber);
      if (student) changeStudent(admissionNumber, { kemis: { ...student.kemis, ...patch } });
    },
    [state, changeStudent],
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
  const setFee = useCallback<SchoolContextValue['setFee']>((grade, fee) => send(`/api/fees/${grade}`, 'PUT', fee), [send]);
  const startTerm = useCallback<SchoolContextValue['startTerm']>((next) => send('/api/term', 'POST', next), [send]);
  const matchPayment = useCallback(
    (paymentId: string, admissionNumber: string) =>
      sendOrWarn(`/api/payments/${paymentId}`, 'PATCH', { admissionNumber }),
    [sendOrWarn],
  );

  const recordPayment = useCallback((payment: NewPayment) => send('/api/payments', 'POST', payment), [send]);

  const addExpense = useCallback(
    (expense: Pick<ExpenseRecord, 'title' | 'category' | 'vendor' | 'amountKES'>) =>
      sendOrWarn('/api/records/expenses', 'POST', expense),
    [sendOrWarn],
  );

  const decideApproval = useCallback(
    (approvalId: string, decision: 'Approved' | 'Rejected') => change('expenses', approvalId, { decision }),
    [change],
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
  const startTrip = useCallback(
    (busId: string, shift: BusTrip['shift']) => send('/api/trips', 'POST', { busId, shift }),
    [send],
  );
  const markRide = useCallback(
    (tripId: string, studentId: string, status: RideStatus) =>
      sendOrWarn(`/api/trips/${tripId}/pupils/${studentId}`, 'PUT', { status }),
    [sendOrWarn],
  );
  const endTrip = useCallback(
    (tripId: string, note: string) => send(`/api/trips/${tripId}/end`, 'POST', { note }),
    [send],
  );
  const requestTransport = useCallback<SchoolContextValue['requestTransport']>(
    (request) => send('/api/transport-requests', 'POST', request),
    [send],
  );
  const pinPickup = useCallback<SchoolContextValue['pinPickup']>(
    (home) => send('/api/pickup-point', 'POST', { home }),
    [send],
  );
  const saveStop = useCallback<SchoolContextValue['saveStop']>(
    (routeId, stopId, stop) =>
      stopId ? send(`/api/stops/${stopId}`, 'PUT', stop) : send(`/api/routes/${routeId}/stops`, 'POST', stop),
    [send],
  );
  const removeStop = useCallback((stopId: string) => sendOrWarn(`/api/stops/${stopId}`, 'DELETE', undefined), [sendOrWarn]);
  const cancelTransport = useCallback(
    (requestId: string) => sendOrWarn(`/api/transport-requests/${requestId}/cancel`, 'POST', {}),
    [sendOrWarn],
  );
  const decideTransport = useCallback<SchoolContextValue['decideTransport']>(
    (requestId, decision, reason) => send(`/api/transport-requests/${requestId}/decide`, 'POST', { decision, reason }),
    [send],
  );
  const updateBusExpiry = useCallback(
    (busId: string, field: 'insuranceExpiry' | 'inspectionExpiry', date: string) => change('buses', busId, { field, date }),
    [change],
  );

  // SMS
  const sendSms = useCallback(
    (recipientName: string, phone: string, message: string, category: SmsMessage['category']) =>
      sendOrWarn('/api/records/smsLogs', 'POST', { recipientName, phone, message, category }),
    [sendOrWarn],
  );

  // Kitchen
  const logMealCount = useCallback(
    (plannedCount: number, servedCount: number, staffCount: number, note: string) =>
      sendOrWarn('/api/records/mealCounts', 'POST', { plannedCount, servedCount, staffCount, note }),
    [sendOrWarn],
  );
  const adjustKitchenStock = useCallback(
    (itemId: string, delta: number) => change('kitchenStock', itemId, { add: delta }),
    [change],
  );

  // Sports
  const recordFixtureResult = useCallback(
    (fixtureId: string, result: string) => change('sportsFixtures', fixtureId, { result }),
    [change],
  );
  const addFixture = useCallback(
    (fixture: Omit<SportsFixture, 'id' | 'status'>) => sendOrWarn('/api/records/sportsFixtures', 'POST', fixture),
    [sendOrWarn],
  );

  // Uniform
  const issueUniform = useCallback(
    (itemId: string, admissionNumber: string, qty: number, paymentStatus: UniformIssue['paymentStatus']) =>
      issue('uniformItems', itemId, { admissionNumber, qty, paymentStatus }),
    [issue],
  );
  const restockUniform = useCallback(
    (itemId: string, qty: number) => change('uniformItems', itemId, { add: qty }),
    [change],
  );

  // Books and library
  const issueTextbook = useCallback(
    (bookId: string, admissionNumber: string) => issue('textbooks', bookId, { admissionNumber }),
    [issue],
  );
  const returnTextbook = useCallback((issueId: string) => change('textbookIssues', issueId, {}), [change]);
  const borrowLibraryBook = useCallback(
    (bookId: string, admissionNumber: string) => issue('libraryBooks', bookId, { admissionNumber }),
    [issue],
  );
  const returnLibraryBook = useCallback((loanId: string) => change('libraryLoans', loanId, {}), [change]);

  // Exams
  const updateExamMark = useCallback(
    (examId: string, studentId: string, score: number | null) =>
      sendOrWarn(`/api/exams/${examId}/marks`, 'PUT', { studentId, score }),
    [sendOrWarn],
  );

  const addExamTimetable = useCallback(
    (timetable: ExamTimetable) => send('/api/exam-timetable', 'POST', timetable),
    [send],
  );
  const setSupervisor = useCallback(
    (examId: string, teacherId: string) => send(`/api/exams/${examId}/supervisor`, 'PUT', { teacherId }),
    [send],
  );
  const setAbsent = useCallback(
    (examId: string, studentId: string, absent: boolean) => send(`/api/exams/${examId}/absences/${studentId}`, 'PUT', { absent }),
    [send],
  );
  const submitMarks = useCallback((examId: string) => send(`/api/exams/${examId}/submit`, 'POST', {}), [send]);
  const reopenMarks = useCallback((examId: string) => send(`/api/exams/${examId}/reopen`, 'POST', {}), [send]);

  const publishResults = useCallback((sitting: Sitting) => send('/api/results/publish', 'POST', sitting), [send]);
  const withdrawResults = useCallback((sitting: Sitting) => send('/api/results/withdraw', 'POST', sitting), [send]);
  const saveRemark = useCallback(
    (studentId: string, body: string) =>
      send(`/api/results/remarks/${studentId}`, 'PUT', { year: server?.year, term: server?.term, body }),
    [send, server?.year, server?.term],
  );

  const addCalendarEntry = useCallback((entry: Omit<CalendarEntry, 'id'>) => send('/api/calendar', 'POST', entry), [send]);
  const removeCalendarEntry = useCallback((id: string) => send(`/api/calendar/${id}`, 'DELETE', {}), [send]);

  const addDepartment = useCallback(
    (name: string, subjects: string[]) => send('/api/departments', 'POST', { name, subjects }),
    [send],
  );
  const removeDepartment = useCallback((id: string) => send(`/api/departments/${id}`, 'DELETE', {}), [send]);

  // Notes from parents
  const sendParentNote = useCallback(
    (studentId: string, body: string) => send('/api/parent-notes', 'POST', { studentId, body }),
    [send],
  );
  const readParentNote = useCallback(
    (noteId: string) => sendOrWarn(`/api/parent-notes/${noteId}/read`, 'POST', {}),
    [sendOrWarn],
  );

  // Alerts sorted by urgency
  const getAlerts = useCallback((): AlertItem[] => {
    const list: AlertItem[] = [];
    if (!state) return list;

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
    const missingMarks = state.examEvents.reduce((sum, e) => sum + e.missing, 0);
    if (missingMarks > 0) {
      list.push({
        id: 'al-exams',
        urgency: 'medium',
        domain: 'exams',
        title: `${missingMarks} missing exam marks`,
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
  }, [state]);

  // Screens wait for the database, so they never show an empty school by mistake.
  if (!state) {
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
        state,
        role,
        reload,
        loadedAt,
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
        setHome,
        requestTransport,
        pinPickup,
        saveStop,
        removeStop,
        cancelTransport,
        decideTransport,
        updateStudentStatus,
        updateStreamCapacity,
        updateKemisRecord,
        submitClassRegister,
        changeRegister,
        term: server?.term ?? '',
        year: server?.year ?? 0,
        setFee,
        startTerm,
        matchPayment,
        recordPayment,
        addExpense,
        decideApproval,
        setClassTeacher,
        setSubjectTeacher,
        updateTeacherAttendance,
        decideLeave,
        requestLeave,
        startTrip,
        markRide,
        endTrip,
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
        addExamTimetable,
        setSupervisor,
        setAbsent,
        submitMarks,
        reopenMarks,
        publishResults,
        withdrawResults,
        saveRemark,
        addDepartment,
        removeDepartment,
        addCalendarEntry,
        removeCalendarEntry,
        sendParentNote,
        readParentNote,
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
