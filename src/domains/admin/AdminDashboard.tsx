import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Check, X } from 'lucide-react';
import {
  StatusSeverity,
  daysUntil,
  formatDateDDMMYYYY,
  formatDateTimeEAT,
  formatKES,
  getTodayISO,
  useSchool,
} from '../../data/schoolData';
import { Button, PageHeader, SearchInput, StatCard, StatusLabel } from '../../components/ui';

interface DomainCardData {
  key: string;
  title: string;
  route: string;
  severity: StatusSeverity;
  statusText: string;
  metrics: { label: string; value: string }[];
}

export const AdminDashboard: React.FC = () => {
  const { state, term, year, decideApproval, getAlerts } = useSchool();
  const [query, setQuery] = useState('');

  const activeStudents = state.students.filter((s) => s.status === 'Active');
  const totalEnrolled = activeStudents.length;

  // Attendance today from register submissions or realistic derived count
  const todayRegs = state.registerSubmissions.filter((r) => r.date === getTodayISO());
  const attendanceToday = useMemo(() => {
    if (todayRegs.length === 0) return { pct: 0, present: 0, total: 0 };
    const entries = todayRegs.flatMap((r) => r.entries);
    const present = entries.filter((e) => e.status === 'Present' || e.status === 'Late').length;
    const pct = entries.length > 0 ? Math.round((present / entries.length) * 1000) / 10 : 100;
    return { pct, present, total: entries.length };
  }, [todayRegs, totalEnrolled]);

  const totalFeesTarget = activeStudents.reduce((a, s) => a + s.termFeeKES + s.transportFeeKES + s.broughtForwardKES, 0);
  const totalFeesCollected = activeStudents.reduce((a, s) => a + s.feePaidKES, 0);
  const totalArrears = activeStudents.reduce((a, s) => a + s.feeBalanceKES, 0);
  const collectionPct = totalFeesTarget > 0 ? Math.round((totalFeesCollected / totalFeesTarget) * 100) : 0;

  const alerts = getAlerts();
  const pendingApprovals = state.approvals.filter((a) => a.status === 'Pending');

  // Unified search across students, parents, teachers, payments
  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    const students = state.students
      .filter((s) => s.name.toLowerCase().includes(q) || s.admissionNumber.toLowerCase().includes(q))
      .slice(0, 5);
    const parents = state.guardians
      .filter((g) => g.name.toLowerCase().includes(q) || g.phone.toLowerCase().includes(q))
      .slice(0, 4);
    const teachers = state.teachers
      .filter((t) => t.name.toLowerCase().includes(q) || t.staffNumber.toLowerCase().includes(q))
      .slice(0, 4);
    const payments = state.payments
      .filter(
        (p) =>
          p.receiptCode.toLowerCase().includes(q) ||
          p.accountNumber.toLowerCase().includes(q) ||
          p.payerName.toLowerCase().includes(q),
      )
      .slice(0, 4);
    return { students, parents, teachers, payments };
  }, [query, state.students, state.guardians, state.teachers, state.payments]);

  // Domain cards
  const domainCards: DomainCardData[] = useMemo(() => {
    const unmatchedPay = state.payments.filter((p) => p.status === 'Unmatched').length;
    const expiringBuses = state.buses.filter(
      (b) => daysUntil(b.insuranceExpiry) <= 30 || daysUntil(b.inspectionExpiry) <= 30,
    ).length;
    const teachersPresent = state.teachers.filter((t) => t.attendanceToday === 'Present').length;
    const pendingLeave = state.leaveRequests.filter((l) => l.status === 'Pending').length;
    const lowKitchen = state.kitchenStock.filter((k) => k.quantity <= k.reorderLevel).length;
    const lowUniform = state.uniformItems.filter((u) => u.quantity <= 5).length;
    const overdueLib = state.libraryLoans.filter((l) => l.status === 'Overdue').length;
    const missingMarks = state.examEvents.reduce((sum, e) => sum + e.missing, 0);
    const noUpi = state.students.filter((s) => s.kemis.status !== 'Registered').length;
    const booksOut = state.textbooks.reduce((a, b) => a + b.issuedCopies, 0);
    const booksTotal = state.textbooks.reduce((a, b) => a + b.totalCopies, 0);
    const upcomingFx = state.sportsFixtures.filter((f) => f.status === 'Upcoming').length;
    const lastMeal = state.mealCounts[0];

    return [
      {
        key: 'finance',
        title: 'Finance',
        route: '/finance',
        severity: unmatchedPay > 0 ? 'red' : totalArrears > 500000 ? 'amber' : 'green',
        statusText: unmatchedPay > 0 ? `${unmatchedPay} unmatched` : 'Reconciled',
        metrics: [
          { label: 'Collected', value: formatKES(totalFeesCollected) },
          { label: 'Arrears', value: formatKES(totalArrears) },
        ],
      },
      {
        key: 'registration',
        title: 'Class Registration',
        route: '/registration',
        severity: noUpi > 10 ? 'amber' : 'green',
        statusText: `${noUpi} KEMIS pending`,
        metrics: [
          { label: 'Active pupils', value: String(totalEnrolled) },
          { label: 'Streams', value: `${state.streams.length} open` },
        ],
      },
      {
        key: 'teachers',
        title: 'Teachers',
        route: '/teachers',
        severity: pendingLeave > 0 ? 'amber' : 'green',
        statusText: pendingLeave > 0 ? `${pendingLeave} leave pending` : 'All staffed',
        metrics: [
          { label: 'Present today', value: `${teachersPresent}/${state.teachers.length}` },
          { label: 'On leave', value: String(state.teachers.filter((t) => t.attendanceToday === 'On Leave').length) },
        ],
      },
      {
        key: 'transport',
        title: 'Transport',
        route: '/transport',
        severity: state.buses.some((b) => daysUntil(b.insuranceExpiry) <= 7) ? 'red' : expiringBuses > 0 ? 'amber' : 'green',
        statusText: expiringBuses > 0 ? `${expiringBuses} compliance due` : 'Compliant',
        metrics: [
          { label: 'Active buses', value: String(state.buses.length) },
          { label: 'Routes', value: String(state.routes.length) },
        ],
      },
      {
        key: 'students',
        title: 'Students & Parents',
        route: '/students',
        severity: 'green',
        statusText: 'Synced',
        metrics: [
          { label: 'Guardians', value: String(state.guardians.length) },
          { label: 'Messages logged', value: String(state.smsLogs.length) },
        ],
      },
      {
        key: 'kitchen',
        title: 'Kitchen',
        route: '/kitchen',
        severity: lowKitchen > 0 ? 'amber' : 'green',
        statusText: lowKitchen > 0 ? `${lowKitchen} low stock` : 'Stocked',
        metrics: [
          { label: 'Meals today', value: `${lastMeal?.servedCount ?? 0}/${lastMeal?.plannedCount ?? 0}` },
          { label: 'Suppliers', value: String(state.suppliers.length) },
        ],
      },
      {
        key: 'sports',
        title: 'Sports',
        route: '/sports',
        severity: state.sportsEquipment.some((e) => e.condition === 'Replace') ? 'amber' : 'green',
        statusText: `${upcomingFx} upcoming`,
        metrics: [
          { label: 'Teams', value: String(state.sportsTeams.length) },
          { label: 'Equipment', value: `${state.sportsEquipment.length} sets` },
        ],
      },
      {
        key: 'uniform',
        title: 'Uniform',
        route: '/uniform',
        severity: lowUniform > 0 ? 'amber' : 'green',
        statusText: lowUniform > 0 ? `${lowUniform} sizes low` : 'In stock',
        metrics: [
          { label: 'SKUs tracked', value: String(state.uniformItems.length) },
          { label: 'Issues logged', value: String(state.uniformIssues.length) },
        ],
      },
      {
        key: 'books',
        title: 'Books',
        route: '/books',
        severity: 'green',
        statusText: 'On track',
        metrics: [
          { label: 'Issued', value: `${booksOut}/${booksTotal}` },
          { label: 'Titles', value: String(state.textbooks.length) },
        ],
      },
      {
        key: 'library',
        title: 'Library',
        route: '/library',
        severity: overdueLib > 0 ? 'red' : 'green',
        statusText: overdueLib > 0 ? `${overdueLib} overdue` : 'No overdue',
        metrics: [
          { label: 'Catalogue', value: `${state.libraryBooks.reduce((a, b) => a + b.totalCopies, 0)} copies` },
          { label: 'Active loans', value: String(state.libraryLoans.filter((l) => l.status !== 'Returned').length) },
        ],
      },
      {
        key: 'exams',
        title: 'Exams',
        route: '/exams',
        severity: missingMarks > 0 ? 'amber' : 'green',
        statusText: missingMarks > 0 ? `${missingMarks} marks missing` : 'Complete',
        metrics: [
          { label: 'Scheduled', value: String(state.examEvents.filter((e) => e.status === 'Scheduled').length) },
          { label: 'Grades', value: 'G1 – G6' },
        ],
      },
    ];
  }, [state, totalArrears, totalEnrolled, totalFeesCollected]);

  const totalSearchHits = searchResults
    ? searchResults.students.length +
      searchResults.parents.length +
      searchResults.teachers.length +
      searchResults.payments.length
    : 0;

  return (
    <div className="space-y-7">
      <PageHeader
        title="School Overview"
        subtitle={`${term} · ${year} · ${formatDateDDMMYYYY(getTodayISO())}`}
        domain="audit"
        action={
          <Link to="/audit">
            <Button variant="secondary" size="sm">View audit log</Button>
          </Link>
        }
      />

      {/* Global Search */}
      <div className="relative">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search any student, parent, teacher, admission number or M-Pesa receipt..."
        />
        {searchResults && (
          <div className="mt-2 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {totalSearchHits === 0 ? (
              <p className="p-4 text-sm text-slate-500">No matches found for “{query}”.</p>
            ) : (
              <>
                {searchResults.students.map((s) => (
                  <Link
                    key={s.id}
                    to="/students"
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#0C1C33] truncate">{s.name}</p>
                      <p className="text-[12px] text-slate-500 font-mono tabular-nums">
                        Student · {s.admissionNumber} · Grade {s.grade} {s.stream}
                      </p>
                    </div>
                    <span className="text-[12px] text-[#1B3A61] shrink-0">Open</span>
                  </Link>
                ))}
                {searchResults.parents.map((g) => (
                  <Link
                    key={g.id}
                    to="/students"
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#0C1C33] truncate">{g.name}</p>
                      <p className="text-[12px] text-slate-500">
                        Parent ({g.relationship}) · {g.phone}
                      </p>
                    </div>
                    <span className="text-[12px] text-[#1B3A61] shrink-0">Open</span>
                  </Link>
                ))}
                {searchResults.teachers.map((t) => (
                  <Link
                    key={t.id}
                    to="/teachers"
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#0C1C33] truncate">{t.name}</p>
                      <p className="text-[12px] text-slate-500">
                        Teacher · {t.staffNumber} · {t.subjects.join(', ')}
                      </p>
                    </div>
                    <span className="text-[12px] text-[#1B3A61] shrink-0">Open</span>
                  </Link>
                ))}
                {searchResults.payments.map((p) => (
                  <Link
                    key={p.id}
                    to="/finance"
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#0C1C33] font-mono tabular-nums truncate">
                        {p.receiptCode} · {formatKES(p.amountKES)}
                      </p>
                      <p className="text-[12px] text-slate-500">
                        Payment · Acct {p.accountNumber} · {p.payerName} · {p.status}
                      </p>
                    </div>
                    <span className="text-[12px] text-[#1B3A61] shrink-0">Open</span>
                  </Link>
                ))}
              </>
            )}
          </div>
        )}
      </div>

      {/* Top Row KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Students enrolled"
          value={String(totalEnrolled)}
          sublabel="Grades 1–6 · 12 streams"
        />
        <StatCard
          label="Attendance today"
          value={`${attendanceToday.pct}%`}
          sublabel={`${attendanceToday.present} of ${attendanceToday.total} marked`}
          severity={attendanceToday.pct >= 92 ? 'green' : 'amber'}
        />
        <StatCard
          label="Fees collected this term"
          value={formatKES(totalFeesCollected)}
          sublabel={`${collectionPct}% of ${formatKES(totalFeesTarget)} target`}
        />
        <StatCard
          label="Outstanding arrears"
          value={formatKES(totalArrears)}
          sublabel={`${activeStudents.filter((s) => s.feeBalanceKES > 0).length} accounts with balance`}
          severity={totalArrears > 400000 ? 'red' : 'amber'}
        />
      </section>

      {/* Alerts + Approvals */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#0C1C33]">Alerts by urgency</h2>
            <span className="text-[12px] font-mono tabular-nums text-slate-500">
              {alerts.length} open
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {alerts.length === 0 ? (
              <p className="p-5 text-sm text-slate-500">All school checks are clear.</p>
            ) : (
              alerts.map((al) => (
                <Link
                  key={al.id}
                  to={al.route}
                  className="flex items-start justify-between gap-4 px-5 py-3.5 hover:bg-slate-50 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[12px] mb-0.5">
                      <StatusLabel
                        severity={al.urgency === 'high' ? 'red' : al.urgency === 'medium' ? 'amber' : 'green'}
                      >
                        {al.urgency === 'high' ? 'Urgent' : al.urgency === 'medium' ? 'Attention' : 'Notice'}
                      </StatusLabel>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="text-slate-500 capitalize">{al.domain}</span>
                    </div>
                    <p className="text-sm font-medium text-[#0C1C33]">{al.title}</p>
                    <p className="text-[13px] text-slate-600 mt-0.5">{al.detail}</p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                </Link>
              ))
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#0C1C33]">Approvals queue</h2>
            <span className="text-[12px] font-mono tabular-nums text-slate-500">
              {pendingApprovals.length} pending
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {pendingApprovals.length === 0 ? (
              <p className="p-5 text-sm text-slate-500">No pending expenses, waivers, or purchases.</p>
            ) : (
              pendingApprovals.map((apr) => (
                <div key={apr.id} className="px-5 py-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-[12px] font-medium text-slate-500">
                      {apr.type} · {apr.requestedBy}
                    </p>
                    <span className="text-sm font-semibold font-mono tabular-nums text-[#0C1C33] shrink-0">
                      {formatKES(apr.amountKES)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-medium text-[#0C1C33]">{apr.title}</p>
                  <p className="text-[13px] text-slate-600 mt-0.5">{apr.detail}</p>
                  <p className="text-[12px] font-mono tabular-nums text-slate-400 mt-1">
                    {formatDateTimeEAT(apr.requestedAt)}
                  </p>
                  <div className="mt-3 flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => decideApproval(apr.id, 'Approved')}
                    >
                      <Check className="w-4 h-4" />
                      Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => decideApproval(apr.id, 'Rejected')}
                    >
                      <X className="w-4 h-4" />
                      Reject
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* One Card Per Domain */}
      <section>
        <h2 className="text-lg font-semibold text-[#0C1C33] mb-3">School domains</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {domainCards.map((card) => (
            <Link
              key={card.key}
              to={card.route}
              className="group bg-white border border-slate-200 hover:border-[#1B3A61] rounded-xl p-5 flex flex-col justify-between transition-colors"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-[#0C1C33] group-hover:text-[#1B3A61]">
                    {card.title}
                  </h3>
                  <div className="mt-0.5">
                    <StatusLabel severity={card.severity}>{card.statusText}</StatusLabel>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#1B3A61] shrink-0 mt-1" />
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-2 gap-3">
                {card.metrics.map((m) => (
                  <div key={m.label}>
                    <p className="text-[12px] text-slate-500">{m.label}</p>
                    <p className="text-[14px] font-semibold font-mono tabular-nums text-[#0C1C33] mt-0.5 truncate">
                      {m.value}
                    </p>
                  </div>
                ))}
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
};
