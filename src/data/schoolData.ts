import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { ApiError, api, useAuth } from '../auth';
import {
  OfflineMutation,
  isOfflineError,
  listQueuedMutations,
  loadCachedSnapshot,
  newMutationId,
  putQueuedMutation,
  removeQueuedMutation,
  saveCachedSnapshot,
} from './offlineSync';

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
export type StudentStatus = 'Active' | 'Transferred out' | 'Withdrawn' | 'Graduated';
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

export type BloodGroup = '' | 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-';
export type VerificationStatus = 'pending' | 'verified' | 'rejected';
export type DisciplineIncidentType =
  | 'Behavioral'
  | 'Academic'
  | 'Attendance'
  | 'Uniform'
  | 'Bullying'
  | 'Property Damage'
  | 'Other';
export type ClubCategory =
  | 'Academic'
  | 'Religious'
  | 'Community'
  | 'Arts & Culture'
  | 'Sports & Games'
  | 'STEM & Innovation'
  | 'Environment';
export type ClubRole = 'member' | 'secretary' | 'chairperson' | 'treasurer';
export type CompetitionLevel = 'school' | 'zonal' | 'county' | 'regional' | 'national';

// KEMIS Record (Registrar & Admin only)
export interface KemisRecord {
  admissionNumber: string;
  upi: string;
  status: KemisStatus;
  dateRegistered: string; // YYYY-MM-DD or ''
  note: string;
  birthCertificateNumber?: string;
  verificationStatus?: VerificationStatus;
  lastSyncedAt?: string;
}

export interface StudentHealthRecord {
  bloodGroup: BloodGroup;
  allergies: string;
  chronicConditions: string;
  medicalNotes: string;
  lastCheckupDate: string;
  nhifNumber: string;
}

export interface DisciplineRecord {
  id: string;
  studentId: string;
  incidentType: DisciplineIncidentType;
  description: string;
  reportedBy: string;
  actionTaken: string;
  suspensionDays: number;
  incidentDate: string;
  parentVisible: boolean;
  resolved: boolean;
  createdAt: string;
}

export interface LeadershipRole {
  id: string;
  studentId: string;
  roleTitle: string;
  scope: string;
  dateAssigned: string;
  dateEnded: string;
  notes: string;
}

export interface Club {
  id: string;
  name: string;
  category: ClubCategory;
  patronTeacherId: string;
  patronTeacherName: string;
  meetingDay: string;
  description: string;
}

export interface ClubMembership {
  id: string;
  clubId: string;
  clubName: string;
  clubCategory: ClubCategory;
  studentId: string;
  role: ClubRole;
  dateJoined: string;
  dateLeft: string;
}

export interface StudentCompetition {
  id: string;
  studentId: string;
  eventName: string;
  category: string;
  level: CompetitionLevel;
  award: string;
  eventDate: string;
  notes: string;
}

export interface Dormitory {
  id: string;
  name: string;
  gender: 'M' | 'F' | 'Mixed';
  capacity: number;
  houseMaster: string;
  occupied: number;
}

export interface BoardingAssignment {
  dormitoryId: string;
  dormitoryName: string;
  bedNumber: string;
  status: 'Active' | 'Checked out' | 'Suspended';
  assignedAt: string;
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
  boardingStatus: 'Day' | 'Lunch Program' | 'Boarding';
  healthNote: string;
  disciplineNote: string;
  healthRecord?: StudentHealthRecord;
  boarding?: BoardingAssignment | null;
  feeBalanceKES: number;
  termFeeKES: number;
  /** This term's bus charge, apart from the term fee. */
  transportFeeKES: number;
  /** Null when none is recorded, or this role may not see it. */
  home: MapPlace | null;
  feePaidKES: number;
  penaltiesKES: number;
  creditKES: number;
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
  updatedAt?: string; // ISO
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
  examKES: number;
  developmentKES: number;
}

export interface PaymentAllocation {
  votehead: string;
  amountKES: number;
}

export interface VoteheadCollection {
  votehead: string;
  priority: number;
  chargedKES: number;
  collectedKES: number;
  outstandingKES: number;
}

export interface FeePenalty {
  id: string;
  studentId: string;
  admissionNumber: string;
  studentName: string;
  year: number;
  term: string;
  amountKES: number;
  category: 'Lost Library Book' | 'Broken Lab Equipment' | 'Late Fee' | 'Damage' | 'Other';
  reason: string;
  recordedBy: string;
  createdAt: string;
}

export interface FeeLedgerSnapshot {
  id: string;
  studentId: string;
  year: number;
  term: string;
  grade: GradeLevel;
  stream: StreamName;
  broughtForwardKES: number;
  tuitionKES: number;
  mealsKES: number;
  activityKES: number;
  booksLevyKES: number;
  examKES: number;
  developmentKES: number;
  transportKES: number;
  penaltiesKES: number;
  paidKES: number;
  closingBalanceKES: number;
  closedAt: string;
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
  allocations?: PaymentAllocation[];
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
  updatedAt?: string; // ISO
  pendingSync?: boolean;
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

export type CbcPerformanceLevel = 'BE' | 'AE' | 'ME' | 'EE';

export interface CbcCompetency {
  id: string;
  subStrandId: string;
  code: string;
  description: string;
  sortOrder: number;
}

export interface CbcSubStrand {
  id: string;
  strandId: string;
  code: string;
  name: string;
  sortOrder: number;
  competencies: CbcCompetency[];
}

export interface CbcStrand {
  id: string;
  learningArea: string;
  grade: GradeLevel;
  code: string;
  name: string;
  sortOrder: number;
  subStrands: CbcSubStrand[];
}

export interface CbcAssessment {
  id: string;
  studentId: string;
  competencyId: string;
  term: string;
  year: number;
  level: CbcPerformanceLevel;
  evidenceNote: string;
  assessedBy: string;
  assessedAt: string;
}

export type PortfolioEvidenceType = 'Photo' | 'Document' | 'Observation' | 'Project' | 'Audio';

export interface LearnerPortfolioEntry {
  id: string;
  studentId: string;
  learningArea: string;
  strandId: string;
  title: string;
  observation: string;
  evidenceType: PortfolioEvidenceType;
  evidenceUrl: string;
  term: string;
  year: number;
  recordedBy: string;
  createdAt: string;
}

export type SchemeStatus = 'Planned' | 'In Progress' | 'Completed';

export interface SchemeOfWorkEntry {
  id: string;
  grade: GradeLevel;
  learningArea: string;
  term: string;
  year: number;
  week: number;
  strand: string;
  subStrand: string;
  lessonTopic: string;
  learningOutcomes: string;
  resources: string;
  assessmentMethod: string;
  status: SchemeStatus;
  teacherId: string;
  teacherName: string;
}

export interface LessonPlanEntry {
  id: string;
  schemeId: string;
  grade: GradeLevel;
  stream: StreamName;
  learningArea: string;
  lessonDate: string;
  lessonTime: string;
  objectives: string;
  activities: string;
  reflection: string;
  teacherId: string;
  teacherName: string;
}

export type SpecialNeedsStatus = 'Active' | 'Monitoring' | 'Exited';

export interface SpecialNeedsRecord {
  id: string;
  studentId: string;
  category: string;
  accommodations: string[];
  extraTimeMinutes: number;
  iepGoals: string;
  supportStrategies: string;
  reviewDate: string;
  status: SpecialNeedsStatus;
  updatedBy: string;
  updatedAt: string;
}

export interface ExamRoom {
  id: string;
  name: string;
  capacity: number;
  rowsCount: number;
  colsCount: number;
}

export interface ExamSeatingAssignment {
  id: string;
  examName: string;
  roomId: string;
  roomName: string;
  studentId: string;
  studentName: string;
  admissionNumber: string;
  seatNumber: number;
  seatLabel: string;
  grade: GradeLevel;
  stream: StreamName;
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
  'Exams officer': ['/exams', '/students', '/registration', '/calendar'],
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
  voteheadPriorities: string[];
  voteheadCollections: VoteheadCollection[];
  feePenalties: FeePenalty[];
  feeLedgerSnapshots: FeeLedgerSnapshot[];
  students: Student[];
  disciplineRecords: DisciplineRecord[];
  leadershipRoles: LeadershipRole[];
  clubs: Club[];
  clubMemberships: ClubMembership[];
  competitions: StudentCompetition[];
  dormitories: Dormitory[];
  cbcStrands: CbcStrand[];
  cbcAssessments: CbcAssessment[];
  learnerPortfolios: LearnerPortfolioEntry[];
  schemesOfWork: SchemeOfWorkEntry[];
  lessonPlans: LessonPlanEntry[];
  specialNeeds: SpecialNeedsRecord[];
  examRooms: ExamRoom[];
  examSeatingPlans: ExamSeatingAssignment[];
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
          totalKES: Math.max(0, s.termFeeKES + s.transportFeeKES + s.broughtForwardKES + (s.penaltiesKES ?? 0)),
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
  updateKemisRecord: (admissionNumber: string, patch: Partial<Omit<KemisRecord, 'admissionNumber'>> & { markSynced?: boolean }) => void;
  saveStudentHealth: (studentId: string, health: StudentHealthRecord) => Promise<Outcome>;
  addDisciplineRecord: (studentId: string, payload: Omit<DisciplineRecord, 'id' | 'studentId' | 'createdAt'>) => Promise<Outcome>;
  updateDisciplineRecord: (id: string, patch: Partial<Pick<DisciplineRecord, 'parentVisible' | 'resolved' | 'actionTaken'>>) => Promise<Outcome>;
  addLeadershipRole: (studentId: string, payload: Omit<LeadershipRole, 'id' | 'studentId'>) => Promise<Outcome>;
  endLeadershipRole: (id: string, dateEnded: string) => Promise<Outcome>;
  addClub: (payload: Omit<Club, 'id' | 'patronTeacherName'>) => Promise<Outcome>;
  addClubMember: (clubId: string, payload: { studentId: string; role: ClubRole; dateJoined: string }) => Promise<Outcome>;
  removeClubMember: (clubId: string, studentId: string) => Promise<Outcome>;
  addCompetition: (studentId: string, payload: Omit<StudentCompetition, 'id' | 'studentId'>) => Promise<Outcome>;
  addDormitory: (payload: Omit<Dormitory, 'id' | 'occupied'>) => Promise<Outcome>;
  assignBoarding: (studentId: string, payload: { dormitoryId: string; bedNumber: string; status: 'Active' | 'Checked out' | 'Suspended' }) => Promise<Outcome>;
  removeBoarding: (studentId: string) => Promise<Outcome>;
  // CBC Competency Hierarchy, Portfolios, Schemes & Lesson Plans
  addCbcStrand: (payload: { grade: GradeLevel; learningArea: string; name: string; code?: string }) => Promise<Outcome>;
  addCbcSubStrand: (payload: { strandId: string; name: string; code?: string }) => Promise<Outcome>;
  addCbcCompetency: (payload: { subStrandId: string; description: string; code?: string }) => Promise<Outcome>;
  upsertCbcAssessment: (payload: { studentId: string; competencyId: string; level: CbcPerformanceLevel; evidenceNote?: string }) => Promise<Outcome>;
  addPortfolioEntry: (payload: { studentId: string; learningArea: string; strandId?: string; title: string; observation: string; evidenceType: PortfolioEvidenceType; evidenceUrl?: string }) => Promise<Outcome>;
  deletePortfolioEntry: (id: string) => Promise<Outcome>;
  addSchemeOfWork: (payload: Omit<SchemeOfWorkEntry, 'id' | 'term' | 'year' | 'status' | 'teacherId' | 'teacherName'>) => Promise<Outcome>;
  importSchemesOfWork: (rows: Omit<SchemeOfWorkEntry, 'id' | 'term' | 'year' | 'status' | 'teacherId' | 'teacherName'>[]) => Promise<Outcome>;
  updateSchemeStatus: (id: string, status: SchemeStatus) => Promise<Outcome>;
  deleteSchemeOfWork: (id: string) => Promise<Outcome>;
  addLessonPlan: (payload: Omit<LessonPlanEntry, 'id' | 'teacherId' | 'teacherName'>) => Promise<Outcome>;
  deleteLessonPlan: (id: string) => Promise<Outcome>;
  // Special Needs & IEP Compliance
  saveSpecialNeeds: (studentId: string, payload: Omit<SpecialNeedsRecord, 'id' | 'studentId' | 'updatedBy' | 'updatedAt'>) => Promise<Outcome>;
  removeSpecialNeeds: (studentId: string) => Promise<Outcome>;
  // Operational Utilities: Bulk Import, Exam Seating, Timetable Optimizer
  bulkImportStudents: (rows: {
    name: string;
    gender: 'M' | 'F';
    grade: GradeLevel;
    stream: StreamName;
    admissionNumber?: string;
    upi?: string;
    guardianName?: string;
    guardianPhone?: string;
    guardianRelationship?: string;
  }[]) => Promise<Outcome>;
  addExamRoom: (payload: { name: string; capacity: number; rowsCount: number; colsCount: number }) => Promise<Outcome>;
  removeExamRoom: (id: string) => Promise<Outcome>;
  generateExamSeating: (payload: { examName: string; grades: GradeLevel[]; roomIds?: string[] }) => Promise<Outcome>;
  clearExamSeating: (examName: string) => Promise<Outcome>;
  optimizeTimetable: (payload?: { grade?: GradeLevel; stream?: StreamName }) => Promise<Outcome>;
  /** Ticked pupils are present, late ones late, and the rest absent. */
  submitClassRegister: (lessonId: string, present: string[], late: string[], note: string) => Promise<Outcome>;
  /** A reason is needed once the day of the register has passed. */
  changeRegister: (id: string, entries: RegisterEntry[], reason: string, note: string) => Promise<Outcome>;
  // Finance
  setFee: (grade: GradeLevel, fee: Omit<FeeStructure, 'id' | 'grade'> & { applyNow: boolean }) => Promise<Outcome>;
  startTerm: (next: { year: number; term: string }) => Promise<Outcome>;
  setVoteheadPriorities: (priorities: string[]) => Promise<Outcome>;
  adjustBroughtForward: (payload: { studentId: string; amountKES: number; mode: 'set' | 'adjust'; reason: string }) => Promise<Outcome>;
  addPenalty: (payload: { studentId: string; amountKES: number; category: FeePenalty['category']; reason: string }) => Promise<Outcome>;
  promoteStudents: (payload: {
    fromGrade: GradeLevel;
    fromStream?: StreamName;
    toGrade?: GradeLevel;
    toStream?: StreamName;
    graduate?: boolean;
    updateTermFee?: boolean;
    studentIds?: string[];
  }) => Promise<Outcome>;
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
  // Offline caching & queued mutation sync
  isOnline: boolean;
  usingCache: boolean;
  syncingQueue: boolean;
  queuedMutations: OfflineMutation[];
  syncOfflineQueue: () => Promise<void>;
  discardOfflineMutation: (id: string) => Promise<void>;
  forceOfflineMutation: (id: string) => Promise<void>;
}

const SchoolContext = createContext<SchoolContextValue | null>(null);

/** Applies queued offline register and boarding mutations optimistically onto server state. */
function applyOfflineOverlay(base: SchoolState, mutations: OfflineMutation[]): SchoolState {
  const active = mutations.filter((m) => m.status === 'pending' || m.status === 'syncing' || m.status === 'conflict');
  if (active.length === 0) return base;

  let registerSubmissions = [...base.registerSubmissions];
  let trips = [...base.trips];

  for (const m of active) {
    if (m.kind === 'register_submit') {
      const exists = registerSubmissions.some(
        (r) =>
          r.date === m.payload.date &&
          r.period === m.payload.period &&
          r.grade === m.payload.grade &&
          r.stream === m.payload.stream,
      );
      if (!exists) {
        const presentSet = new Set(m.payload.present);
        const lateSet = new Set(m.payload.late);
        const entries: RegisterEntry[] = base.students
          .filter((s) => s.grade === m.payload.grade && s.stream === m.payload.stream && s.status === 'Active')
          .sort((a, b) => a.admissionNumber.localeCompare(b.admissionNumber))
          .map((s) => ({
            studentId: s.id,
            admissionNumber: s.admissionNumber,
            studentName: s.name,
            status: lateSet.has(s.id) ? 'Late' : presentSet.has(s.id) ? 'Present' : 'Absent',
          }));
        registerSubmissions = [
          {
            id: `offline-${m.id}`,
            date: m.payload.date,
            lesson: `${m.payload.subject} (${m.payload.period})`,
            grade: m.payload.grade as GradeLevel,
            stream: m.payload.stream as StreamName,
            teacherId: m.payload.teacherId,
            teacherName: m.payload.teacherName,
            subject: m.payload.subject,
            period: m.payload.period,
            note: m.payload.note,
            submittedAt: m.createdAt,
            updatedAt: m.createdAt,
            syncStatus: 'pending_offline',
            entries,
            corrections: [],
          },
          ...registerSubmissions,
        ];
      }
    } else if (m.kind === 'register_change') {
      registerSubmissions = registerSubmissions.map((sub) => {
        if (sub.id !== m.payload.registerId) return sub;
        return {
          ...sub,
          note: m.payload.note,
          syncStatus: 'pending_offline',
          entries: sub.entries.map((e) => ({
            ...e,
            status: m.payload.marks[e.studentId] ?? e.status,
          })),
        };
      });
    } else if (m.kind === 'trip_mark') {
      trips = trips.map((t) => {
        if (t.id !== m.payload.tripId) return t;
        return {
          ...t,
          pupils: t.pupils.map((p) => {
            if (p.studentId !== m.payload.studentId) return p;
            return {
              ...p,
              status: m.payload.status,
              boardedAt:
                m.payload.status === 'On bus'
                  ? (p.boardedAt ?? m.createdAt)
                  : m.payload.status === 'Dropped off'
                    ? p.boardedAt
                    : null,
              droppedAt: m.payload.status === 'Dropped off' ? m.createdAt : null,
              pendingSync: true,
            };
          }),
        };
      });
    }
  }

  return { ...base, registerSubmissions, trips };
}

export const SchoolProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { account } = useAuth();
  const role = account.role;
  const accountKey = account.username;

  const [server, setServer] = useState<ServerData | null>(null);
  const [loadedAt, setLoadedAt] = useState('');
  const readAt = useRef(0);
  const [loadError, setLoadError] = useState('');
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [usingCache, setUsingCache] = useState(false);
  const [syncingQueue, setSyncingQueue] = useState(false);
  const [queuedMutations, setQueuedMutations] = useState<OfflineMutation[]>([]);
  const syncInFlight = useRef(false);

  const refreshQueue = useCallback(async () => {
    const items = await listQueuedMutations(accountKey);
    setQueuedMutations(items);
    return items;
  }, [accountKey]);

  const latest = useRef(0);
  const reload = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const data = await api<ServerData>('/api/school');
      // A slower, older answer must not replace a newer one.
      if (turn !== latest.current) return;
      readAt.current = performance.now();
      setServer(data);
      setUsingCache(false);
      setLoadedAt(new Date().toISOString());
      setLoadError('');
      setIsOnline(true);
      void saveCachedSnapshot(accountKey, data);
    } catch (problem) {
      if (isOfflineError(problem)) {
        setIsOnline(false);
        const cached = await loadCachedSnapshot<ServerData>(accountKey);
        if (cached && turn === latest.current) {
          readAt.current = performance.now();
          setServer(cached.data);
          setUsingCache(true);
          setLoadedAt(cached.cachedAt);
          setLoadError('');
          return;
        }
      }
      setLoadError(problem instanceof Error ? problem.message : String(problem));
    }
  }, [accountKey]);

  const syncOfflineQueue = useCallback(async () => {
    if (syncInFlight.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setIsOnline(false);
      return;
    }
    syncInFlight.current = true;
    setSyncingQueue(true);
    try {
      const items = await listQueuedMutations(accountKey);
      const pending = items.filter((m) => m.status === 'pending');
      if (pending.length === 0) return;

      let freshServer: ServerData | null = null;
      for (let i = 0; i < pending.length; i++) {
        const m = pending[i];
        await putQueuedMutation({ ...m, status: 'syncing', error: undefined, conflictDetail: undefined });
        await refreshQueue();

        try {
          if (m.kind === 'register_submit') {
            await api('/api/registers', 'POST', {
              lessonId: m.payload.lessonId,
              present: m.payload.present,
              late: m.payload.late,
              note: m.payload.note,
            });
          } else if (m.kind === 'register_change') {
            let expectedUpdatedAt = m.payload.expectedUpdatedAt;
            if (freshServer) {
              const latestReg = freshServer.registerSubmissions.find((r) => r.id === m.payload.registerId);
              if (latestReg) expectedUpdatedAt = latestReg.updatedAt ?? latestReg.submittedAt ?? expectedUpdatedAt;
            }
            await api(`/api/registers/${m.payload.registerId}`, 'PUT', {
              marks: m.payload.marks,
              reason: m.payload.reason,
              note: m.payload.note,
              expectedUpdatedAt,
            });
          } else if (m.kind === 'trip_mark') {
            let expectedUpdatedAt = m.payload.expectedUpdatedAt;
            if (freshServer) {
              const latestPupil = freshServer.trips
                .find((t) => t.id === m.payload.tripId)
                ?.pupils.find((p) => p.studentId === m.payload.studentId);
              if (latestPupil) expectedUpdatedAt = latestPupil.updatedAt ?? expectedUpdatedAt;
            }
            await api(`/api/trips/${m.payload.tripId}/pupils/${m.payload.studentId}`, 'PUT', {
              status: m.payload.status,
              expectedUpdatedAt,
            });
          }

          setIsOnline(true);
          await removeQueuedMutation(m.id);

          // If another queued mutation targets the same entity, refresh server timestamps first.
          const hasDependent = pending.slice(i + 1).some((next) => next.entityKey === m.entityKey);
          freshServer = hasDependent ? await api<ServerData>('/api/school') : null;
        } catch (err) {
          if (isOfflineError(err)) {
            setIsOnline(false);
            await putQueuedMutation({ ...m, status: 'pending' });
            break;
          }
          const message = err instanceof Error ? err.message : String(err);
          if (err instanceof ApiError && err.status === 409) {
            await putQueuedMutation({ ...m, status: 'conflict', conflictDetail: message });
          } else {
            await putQueuedMutation({ ...m, status: 'failed', error: message });
          }
        }
      }
    } finally {
      await refreshQueue();
      await reload();
      syncInFlight.current = false;
      setSyncingQueue(false);
    }
  }, [accountKey, refreshQueue, reload]);

  const discardOfflineMutation = useCallback(
    async (id: string) => {
      await removeQueuedMutation(id);
      await refreshQueue();
      await reload();
    },
    [refreshQueue, reload],
  );

  const forceOfflineMutation = useCallback(
    async (id: string) => {
      const items = await listQueuedMutations(accountKey);
      const target = items.find((m) => m.id === id);
      if (!target) return;

      if (target.kind === 'register_change') {
        await putQueuedMutation({
          ...target,
          status: 'pending',
          error: undefined,
          conflictDetail: undefined,
          payload: { ...target.payload, expectedUpdatedAt: null },
        });
      } else if (target.kind === 'trip_mark') {
        await putQueuedMutation({
          ...target,
          status: 'pending',
          error: undefined,
          conflictDetail: undefined,
          payload: { ...target.payload, expectedUpdatedAt: null },
        });
      } else {
        await putQueuedMutation({
          ...target,
          status: 'pending',
          error: undefined,
          conflictDetail: undefined,
        });
      }
      await refreshQueue();
      await syncOfflineQueue();
    },
    [accountKey, refreshQueue, syncOfflineQueue],
  );

  useEffect(() => {
    void refreshQueue().then((items) => {
      if (items.some((m) => m.status === 'pending') && (typeof navigator === 'undefined' || navigator.onLine)) {
        void syncOfflineQueue();
      }
    });
    const onOnline = () => {
      setIsOnline(true);
      void syncOfflineQueue();
    };
    const onOffline = () => setIsOnline(false);
    const onFocus = () => {
      void reload();
      void syncOfflineQueue();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('focus', onFocus);
    };
  }, [refreshQueue, reload, syncOfflineQueue]);

  useEffect(() => {
    void reload();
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
  const state = useMemo(() => {
    if (!server) return null;
    return applyOfflineOverlay(toState(server, today), queuedMutations);
  }, [server, today, queuedMutations]);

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
    (admissionNumber: string, patch: Partial<Omit<KemisRecord, 'admissionNumber'>> & { markSynced?: boolean }) => {
      const student = state?.students.find((s) => s.admissionNumber === admissionNumber);
      if (student) changeStudent(admissionNumber, { kemis: { ...student.kemis, ...patch } });
    },
    [state, changeStudent],
  );

  const saveStudentHealth = useCallback(
    (studentId: string, health: StudentHealthRecord) => send(`/api/students/${studentId}/health`, 'PUT', health),
    [send],
  );

  const addDisciplineRecord = useCallback(
    (studentId: string, payload: Omit<DisciplineRecord, 'id' | 'studentId' | 'createdAt'>) =>
      send(`/api/students/${studentId}/discipline`, 'POST', payload),
    [send],
  );

  const updateDisciplineRecord = useCallback(
    (id: string, patch: Partial<Pick<DisciplineRecord, 'parentVisible' | 'resolved' | 'actionTaken'>>) =>
      send(`/api/discipline/${id}`, 'PATCH', patch),
    [send],
  );

  const addLeadershipRole = useCallback(
    (studentId: string, payload: Omit<LeadershipRole, 'id' | 'studentId'>) =>
      send(`/api/students/${studentId}/leadership`, 'POST', payload),
    [send],
  );

  const endLeadershipRole = useCallback(
    (id: string, dateEnded: string) => send(`/api/leadership/${id}`, 'PATCH', { dateEnded }),
    [send],
  );

  const addClub = useCallback(
    (payload: Omit<Club, 'id' | 'patronTeacherName'>) => send('/api/clubs', 'POST', payload),
    [send],
  );

  const addClubMember = useCallback(
    (clubId: string, payload: { studentId: string; role: ClubRole; dateJoined: string }) =>
      send(`/api/clubs/${clubId}/members`, 'POST', payload),
    [send],
  );

  const removeClubMember = useCallback(
    (clubId: string, studentId: string) => send(`/api/clubs/${clubId}/members/${studentId}`, 'DELETE', {}),
    [send],
  );

  const addCompetition = useCallback(
    (studentId: string, payload: Omit<StudentCompetition, 'id' | 'studentId'>) =>
      send(`/api/students/${studentId}/competitions`, 'POST', payload),
    [send],
  );

  const addDormitory = useCallback(
    (payload: Omit<Dormitory, 'id' | 'occupied'>) => send('/api/dormitories', 'POST', payload),
    [send],
  );

  const assignBoarding = useCallback(
    (studentId: string, payload: { dormitoryId: string; bedNumber: string; status: 'Active' | 'Checked out' | 'Suspended' }) =>
      send(`/api/students/${studentId}/boarding`, 'PUT', payload),
    [send],
  );

  const removeBoarding = useCallback(
    (studentId: string) => send(`/api/students/${studentId}/boarding`, 'DELETE', {}),
    [send],
  );
  const addCbcStrand = useCallback<SchoolContextValue['addCbcStrand']>(
    (payload) => send('/api/cbc/strands', 'POST', payload),
    [send],
  );
  const addCbcSubStrand = useCallback<SchoolContextValue['addCbcSubStrand']>(
    (payload) => send('/api/cbc/sub-strands', 'POST', payload),
    [send],
  );
  const addCbcCompetency = useCallback<SchoolContextValue['addCbcCompetency']>(
    (payload) => send('/api/cbc/competencies', 'POST', payload),
    [send],
  );
  const upsertCbcAssessment = useCallback<SchoolContextValue['upsertCbcAssessment']>(
    (payload) => send('/api/cbc/assessments', 'PUT', payload),
    [send],
  );
  const addPortfolioEntry = useCallback<SchoolContextValue['addPortfolioEntry']>(
    (payload) => send('/api/portfolios', 'POST', payload),
    [send],
  );
  const deletePortfolioEntry = useCallback(
    (id: string) => send(`/api/portfolios/${id}`, 'DELETE', {}),
    [send],
  );
  const addSchemeOfWork = useCallback<SchoolContextValue['addSchemeOfWork']>(
    (payload) => send('/api/schemes', 'POST', payload),
    [send],
  );
  const importSchemesOfWork = useCallback<SchoolContextValue['importSchemesOfWork']>(
    (rows) => send('/api/schemes/import', 'POST', { rows }),
    [send],
  );
  const updateSchemeStatus = useCallback<SchoolContextValue['updateSchemeStatus']>(
    (id, status) => send(`/api/schemes/${id}`, 'PATCH', { status }),
    [send],
  );
  const deleteSchemeOfWork = useCallback(
    (id: string) => send(`/api/schemes/${id}`, 'DELETE', {}),
    [send],
  );
  const addLessonPlan = useCallback<SchoolContextValue['addLessonPlan']>(
    (payload) => send('/api/lesson-plans', 'POST', payload),
    [send],
  );
  const deleteLessonPlan = useCallback(
    (id: string) => send(`/api/lesson-plans/${id}`, 'DELETE', {}),
    [send],
  );
  const saveSpecialNeeds = useCallback<SchoolContextValue['saveSpecialNeeds']>(
    (studentId, payload) => send(`/api/students/${studentId}/special-needs`, 'PUT', payload),
    [send],
  );
  const removeSpecialNeeds = useCallback(
    (studentId: string) => send(`/api/students/${studentId}/special-needs`, 'DELETE', {}),
    [send],
  );
  const bulkImportStudents = useCallback<SchoolContextValue['bulkImportStudents']>(
    (rows) => send('/api/students/bulk-import', 'POST', { rows }),
    [send],
  );
  const addExamRoom = useCallback<SchoolContextValue['addExamRoom']>(
    (payload) => send('/api/exam-rooms', 'POST', payload),
    [send],
  );
  const removeExamRoom = useCallback(
    (id: string) => send(`/api/exam-rooms/${id}`, 'DELETE', {}),
    [send],
  );
  const generateExamSeating = useCallback<SchoolContextValue['generateExamSeating']>(
    (payload) => send('/api/exam-seating/generate', 'POST', payload),
    [send],
  );
  const clearExamSeating = useCallback(
    (examName: string) => send(`/api/exam-seating/${encodeURIComponent(examName)}`, 'DELETE', {}),
    [send],
  );
  const optimizeTimetable = useCallback<SchoolContextValue['optimizeTimetable']>(
    (payload) => send('/api/timetable/optimize', 'POST', payload ?? {}),
    [send],
  );

  const submitClassRegister = useCallback(
    async (lessonId: string, present: string[], late: string[], note: string): Promise<Outcome> => {
      try {
        await api('/api/registers', 'POST', { lessonId, present, late, note });
        setIsOnline(true);
        await reload();
        return { ok: true };
      } catch (problem) {
        if (isOfflineError(problem)) {
          setIsOnline(false);
          const lesson = state?.timetable.find((l) => l.id === lessonId);
          if (!lesson) {
            return { ok: false, error: 'Cannot queue register offline: lesson details not cached.' };
          }
          await putQueuedMutation({
            id: newMutationId(),
            accountKey,
            kind: 'register_submit',
            entityKey: `register-lesson:${lessonId}:${today}`,
            label: `Submit ${lesson.subject} · Grade ${lesson.grade} ${lesson.stream}`,
            createdAt: new Date().toISOString(),
            status: 'pending',
            payload: {
              lessonId,
              date: today,
              period: lesson.period,
              subject: lesson.subject,
              grade: lesson.grade,
              stream: lesson.stream,
              teacherId: lesson.teacherId,
              teacherName: lesson.teacherName,
              present,
              late,
              note,
            },
          });
          await refreshQueue();
          return { ok: true };
        }
        await reload();
        return { ok: false, error: problem instanceof Error ? problem.message : String(problem) };
      }
    },
    [accountKey, refreshQueue, reload, state?.timetable, today],
  );

  const changeRegister = useCallback(
    async (id: string, entries: RegisterEntry[], reason: string, note: string): Promise<Outcome> => {
      if (id.startsWith('offline-')) {
        const mutId = id.slice('offline-'.length);
        const existing = queuedMutations.find((m) => m.id === mutId && m.kind === 'register_submit');
        if (existing && existing.kind === 'register_submit') {
          await putQueuedMutation({
            ...existing,
            payload: {
              ...existing.payload,
              present: entries.filter((e) => e.status === 'Present').map((e) => e.studentId),
              late: entries.filter((e) => e.status === 'Late').map((e) => e.studentId),
              note,
            },
          });
          await refreshQueue();
          return { ok: true };
        }
      }

      const marks = Object.fromEntries(entries.map((e) => [e.studentId, e.status]));
      const existingSub = server?.registerSubmissions.find((r) => r.id === id);
      const expectedUpdatedAt = existingSub?.updatedAt ?? existingSub?.submittedAt ?? null;
      try {
        await api(`/api/registers/${id}`, 'PUT', { marks, reason, note, expectedUpdatedAt });
        setIsOnline(true);
        await reload();
        return { ok: true };
      } catch (problem) {
        if (isOfflineError(problem)) {
          setIsOnline(false);
          const label = existingSub
            ? `Update ${existingSub.subject} · Grade ${existingSub.grade} ${existingSub.stream}`
            : 'Update class register';
          await putQueuedMutation({
            id: newMutationId(),
            accountKey,
            kind: 'register_change',
            entityKey: `register:${id}`,
            label,
            createdAt: new Date().toISOString(),
            status: 'pending',
            payload: { registerId: id, marks, reason, note, expectedUpdatedAt },
          });
          await refreshQueue();
          return { ok: true };
        }
        await reload();
        return { ok: false, error: problem instanceof Error ? problem.message : String(problem) };
      }
    },
    [accountKey, queuedMutations, refreshQueue, reload, server?.registerSubmissions],
  );

  // Finance
  const setFee = useCallback<SchoolContextValue['setFee']>((grade, fee) => send(`/api/fees/${grade}`, 'PUT', fee), [send]);
  const startTerm = useCallback<SchoolContextValue['startTerm']>((next) => send('/api/term', 'POST', next), [send]);
  const setVoteheadPriorities = useCallback<SchoolContextValue['setVoteheadPriorities']>(
    (priorities) => send('/api/votehead-priorities', 'PUT', { priorities }),
    [send],
  );
  const adjustBroughtForward = useCallback<SchoolContextValue['adjustBroughtForward']>(
    (payload) => send('/api/fees/brought-forward', 'POST', payload),
    [send],
  );
  const addPenalty = useCallback<SchoolContextValue['addPenalty']>(
    (payload) => send('/api/penalties', 'POST', payload),
    [send],
  );
  const promoteStudents = useCallback<SchoolContextValue['promoteStudents']>(
    (payload) => send('/api/students/promote', 'POST', payload),
    [send],
  );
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
    (tripId: string, studentId: string, status: RideStatus) => {
      const trip = server?.trips.find((t) => t.id === tripId);
      const pupil = trip?.pupils.find((p) => p.studentId === studentId);
      const expectedUpdatedAt = pupil?.updatedAt ?? null;
      void api(`/api/trips/${tripId}/pupils/${studentId}`, 'PUT', { status, expectedUpdatedAt })
        .then(() => {
          setIsOnline(true);
          return reload();
        })
        .catch(async (problem) => {
          if (isOfflineError(problem)) {
            setIsOnline(false);
            await putQueuedMutation({
              id: newMutationId(),
              accountKey,
              kind: 'trip_mark',
              entityKey: `trip-pupil:${tripId}:${studentId}`,
              label: `Mark ${pupil?.studentName ?? 'pupil'}: ${status}`,
              createdAt: new Date().toISOString(),
              status: 'pending',
              payload: { tripId, studentId, status, expectedUpdatedAt },
            });
            await refreshQueue();
            return;
          }
          window.alert(problem instanceof Error ? problem.message : String(problem));
          await reload();
        });
    },
    [accountKey, refreshQueue, reload, server?.trips],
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
        saveStudentHealth,
        addDisciplineRecord,
        updateDisciplineRecord,
        addLeadershipRole,
        endLeadershipRole,
        addClub,
        addClubMember,
        removeClubMember,
        addCompetition,
        addDormitory,
        assignBoarding,
        removeBoarding,
        addCbcStrand,
        addCbcSubStrand,
        addCbcCompetency,
        upsertCbcAssessment,
        addPortfolioEntry,
        deletePortfolioEntry,
        addSchemeOfWork,
        importSchemesOfWork,
        updateSchemeStatus,
        deleteSchemeOfWork,
        addLessonPlan,
        deleteLessonPlan,
        saveSpecialNeeds,
        removeSpecialNeeds,
        bulkImportStudents,
        addExamRoom,
        removeExamRoom,
        generateExamSeating,
        clearExamSeating,
        optimizeTimetable,
        submitClassRegister,
        changeRegister,
        term: server?.term ?? '',
        year: server?.year ?? 0,
        setFee,
        startTerm,
        setVoteheadPriorities,
        adjustBroughtForward,
        addPenalty,
        promoteStudents,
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
        isOnline,
        usingCache,
        syncingQueue,
        queuedMutations,
        syncOfflineQueue,
        discardOfflineMutation,
        forceOfflineMutation,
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
