import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ActivityLog } from './ActivityLog';
import { AuthGate } from './auth';
import { AccountsPage } from './domains/admin/AccountsPage';
import { ROLE_HOME, SchoolProvider, useSchool } from './data/schoolData';
import { AppShell } from './components/layout/AppShell';
import { RoleGuard } from './components/layout/RoleGuard';
import { AdminDashboard } from './domains/admin/AdminDashboard';
import { AuditLogPage } from './domains/admin/AuditLogPage';
import { RegistrationModule } from './domains/registration/RegistrationModule';
import { RegisterPage } from './domains/registration/RegisterPage';
import { FinanceDomain } from './domains/finance/FinanceDomain';
import { TeachersDomain } from './domains/teachers/TeachersDomain';
import { TransportDomain } from './domains/transport/TransportDomain';
import { StudentsDomain } from './domains/students/StudentsDomain';
import { KitchenDomain } from './domains/kitchen/KitchenDomain';
import { SportsDomain } from './domains/sports/SportsDomain';
import { UniformDomain } from './domains/uniform/UniformDomain';
import { BooksDomain } from './domains/books/BooksDomain';
import { LibraryDomain } from './domains/library/LibraryDomain';
import { ExamsDomain } from './domains/exams/ExamsDomain';
import { CalendarPage } from './domains/calendar/CalendarPage';
import { ParentPortal } from './domains/parent/ParentPortal';
import { TeacherPortal } from './domains/teachers/TeacherPortal';
import { DriverPortal } from './domains/transport/DriverPortal';

function HomeRedirect() {
  const { role } = useSchool();
  if (role === 'Admin') return <AdminDashboard />;
  return <Navigate to={ROLE_HOME[role]} replace />;
}

export default function App() {
  return (
    <AuthGate>
      <SchoolProvider>
        <BrowserRouter>
          <ActivityLog />
          <AppShell>
            <Routes>
              <Route path="/" element={<HomeRedirect />} />
              <Route
                path="/portal"
                element={
                  <RoleGuard path="/portal">
                    <TeacherPortal />
                  </RoleGuard>
                }
              />
              <Route
                path="/register/:lessonId"
                element={
                  <RoleGuard path="/register">
                    <RegisterPage />
                  </RoleGuard>
                }
              />
              <Route
                path="/accounts"
                element={
                  <RoleGuard path="/accounts" allowedRoles={['Admin']}>
                    <AccountsPage />
                  </RoleGuard>
                }
              />
              <Route
                path="/audit"
                element={
                  <RoleGuard path="/audit" allowedRoles={['Admin']}>
                    <AuditLogPage />
                  </RoleGuard>
                }
              />
              <Route
                path="/registration"
                element={
                  <RoleGuard path="/registration">
                    <RegistrationModule />
                  </RoleGuard>
                }
              />
              <Route
                path="/finance"
                element={
                  <RoleGuard path="/finance">
                    <FinanceDomain />
                  </RoleGuard>
                }
              />
              <Route
                path="/teachers"
                element={
                  <RoleGuard path="/teachers">
                    <TeachersDomain />
                  </RoleGuard>
                }
              />
              <Route
                path="/transport"
                element={
                  <RoleGuard path="/transport">
                    <TransportDomain />
                  </RoleGuard>
                }
              />
              <Route
                path="/students"
                element={
                  <RoleGuard path="/students">
                    <StudentsDomain />
                  </RoleGuard>
                }
              />
              <Route
                path="/kitchen"
                element={
                  <RoleGuard path="/kitchen">
                    <KitchenDomain />
                  </RoleGuard>
                }
              />
              <Route
                path="/sports"
                element={
                  <RoleGuard path="/sports">
                    <SportsDomain />
                  </RoleGuard>
                }
              />
              <Route
                path="/uniform"
                element={
                  <RoleGuard path="/uniform">
                    <UniformDomain />
                  </RoleGuard>
                }
              />
              <Route
                path="/books"
                element={
                  <RoleGuard path="/books">
                    <BooksDomain />
                  </RoleGuard>
                }
              />
              <Route
                path="/library"
                element={
                  <RoleGuard path="/library">
                    <LibraryDomain />
                  </RoleGuard>
                }
              />
              <Route
                path="/exams"
                element={
                  <RoleGuard path="/exams">
                    <ExamsDomain />
                  </RoleGuard>
                }
              />
              <Route
                path="/calendar"
                element={
                  <RoleGuard path="/calendar">
                    <CalendarPage />
                  </RoleGuard>
                }
              />
              <Route
                path="/parent"
                element={
                  <RoleGuard path="/parent">
                    <ParentPortal />
                  </RoleGuard>
                }
              />
              <Route
                path="/drive"
                element={
                  <RoleGuard path="/drive">
                    <DriverPortal />
                  </RoleGuard>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </AppShell>
        </BrowserRouter>
      </SchoolProvider>
    </AuthGate>
  );
}
