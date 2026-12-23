import { useEffect, type ReactNode } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { Brand } from '@/components/Brand';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { LanguageProvider } from '@/context/LanguageContext';
import { ToastProvider } from '@/context/ToastContext';
import { FullscreenLoader } from '@/components/ui/primitives';
import type { Role } from '@/types';

import LandingPage from '@/pages/LandingPage';
import LoginPage from '@/pages/LoginPage';
import RegisterPage from '@/pages/RegisterPage';
import ForgotPasswordPage from '@/pages/ForgotPasswordPage';
import InvitePage from '@/pages/InvitePage';
import VerifyEmailPage from '@/pages/VerifyEmailPage';
import VerifyDocumentPage from '@/pages/VerifyDocumentPage';
import NotFoundPage from '@/pages/NotFoundPage';

import PortalOverviewPage from '@/pages/portal/PortalOverviewPage';
import FindParkingPage from '@/pages/portal/FindParkingPage';
import MyBookingsPage from '@/pages/portal/MyBookingsPage';
import BookingDetailPage from '@/pages/portal/BookingDetailPage';
import PortalDocumentsPage from '@/pages/portal/PortalDocumentsPage';
import PortalNotificationsPage from '@/pages/portal/PortalNotificationsPage';
import ProfilePage from '@/pages/portal/ProfilePage';

import EditorOverviewPage from '@/pages/editor/EditorOverviewPage';
import EditorBookingsPage from '@/pages/editor/EditorBookingsPage';
import EditorInventoryPage from '@/pages/editor/EditorInventoryPage';
import EditorCustomersPage from '@/pages/editor/EditorCustomersPage';
import EditorReportsPage from '@/pages/editor/EditorReportsPage';
import EditorAccountPage from '@/pages/editor/EditorAccountPage';

import AdminOverviewPage from '@/pages/admin/AdminOverviewPage';
import AdminBookingsPage from '@/pages/admin/AdminBookingsPage';
import AdminInventoryPage from '@/pages/admin/AdminInventoryPage';
import AdminProjectsPage from '@/pages/admin/AdminProjectsPage';
import AdminCustomersPage from '@/pages/admin/AdminCustomersPage';
import AdminTeamPage from '@/pages/admin/AdminTeamPage';
import AdminReportsPage from '@/pages/admin/AdminReportsPage';
import AdminAuditLogsPage from '@/pages/admin/AdminAuditLogsPage';
import AdminMessagesPage from '@/pages/admin/AdminMessagesPage';
import AdminSettingsPage from '@/pages/admin/AdminSettingsPage';
import AdminEligibilityPage from '@/pages/admin/AdminEligibilityPage';
import AdminInvitationsPage from '@/pages/admin/AdminInvitationsPage';
import AdminSlaPage from '@/pages/admin/AdminSlaPage';
import AdminReassignmentsPage from '@/pages/admin/AdminReassignmentsPage';

import DeveloperOverviewPage from '@/pages/developer/DeveloperOverviewPage';
import DeveloperUsersPage from '@/pages/developer/DeveloperUsersPage';
import DeveloperPermissionsPage from '@/pages/developer/DeveloperPermissionsPage';
import DeveloperHealthPage from '@/pages/developer/DeveloperHealthPage';
import DeveloperSettingsPage from '@/pages/developer/DeveloperSettingsPage';
import DeveloperAuditLogsPage from '@/pages/developer/DeveloperAuditLogsPage';

// ── Route guards ─────────────────────────────────────────────────────────────

function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { status, role, homePath } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <FullscreenLoader label="Checking your access…" />;
  if (status === 'signed_out') {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  if (status === 'incomplete') return <Navigate to="/register?complete=1" replace />;
  if (!role) return <Navigate to="/login" replace />;
  if (!roles.includes(role)) return <Navigate to={homePath} replace />;
  return <>{children}</>;
}

function RedirectIfAuthed({ children }: { children: ReactNode }) {
  const { status, homePath } = useAuth();
  if (status === 'loading') return <FullscreenLoader label="Checking your session…" />;
  if (status === 'signed_in') return <Navigate to={homePath} replace />;
  return <>{children}</>;
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  }, [pathname]);
  return null;
}

/** Public wrapper for the standalone 404 view. */
function PublicNotFound() {
  const { status, homePath } = useAuth();
  return (
    <div className="flex min-h-screen flex-col bg-paper">
      <header className="border-b border-ink/8 bg-cream/80 px-5 py-4">
        <div className="mx-auto flex max-w-5xl items-center justify-between">
          <Brand to={status === 'signed_in' ? homePath : '/'} />
          <Link
            to={status === 'signed_in' ? homePath : '/'}
            className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-500 hover:text-ink"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden /> {status === 'signed_in' ? 'Back to workspace' : 'Back to home'}
          </Link>
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center px-5 py-16">
        <NotFoundPage />
      </main>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <LanguageProvider>
            <ScrollToTop />
            <Routes>
            {/* Public */}
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/forgot-password" element={
                <RedirectIfAuthed>
                  <ForgotPasswordPage />
                </RedirectIfAuthed>
              }
            />
            <Route path="/invite" element={<InvitePage />} />
            <Route path="/invite/:token" element={<InvitePage />} />
            <Route path="/verify-email/:token" element={<VerifyEmailPage />} />
            <Route path="/verify-email" element={<VerifyEmailPage />} />
            {/* Public QR verification for allotment letters (no login). */}
            <Route path="/verify/:verificationId" element={<VerifyDocumentPage />} />

            {/* Customer portal (Viewer) */}
            <Route
              path="/portal"
              element={
                <RequireRole roles={['viewer']}>
                  <AppShell />
                </RequireRole>
              }
            >
              <Route index element={<PortalOverviewPage />} />
              <Route path="find" element={<FindParkingPage />} />
              <Route path="bookings" element={<MyBookingsPage />} />
              <Route path="bookings/:bookingId" element={<BookingDetailPage />} />
              <Route path="documents" element={<PortalDocumentsPage />} />
              <Route path="notifications" element={<PortalNotificationsPage />} />
              <Route path="profile" element={<ProfilePage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>

            {/* Editor workspace */}
            <Route
              path="/editor"
              element={
                <RequireRole roles={['editor']}>
                  <AppShell />
                </RequireRole>
              }
            >
              <Route index element={<EditorOverviewPage />} />
              <Route path="bookings" element={<EditorBookingsPage />} />
              <Route path="inventory" element={<EditorInventoryPage />} />
              <Route path="customers" element={<EditorCustomersPage />} />
              <Route path="reports" element={<EditorReportsPage />} />
              <Route path="account" element={<EditorAccountPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>

            {/* Admin console (Admin + Developer) */}
            <Route
              path="/admin"
              element={
                <RequireRole roles={['admin', 'developer']}>
                  <AppShell />
                </RequireRole>
              }
            >
              <Route index element={<AdminOverviewPage />} />
              <Route path="bookings" element={<AdminBookingsPage />} />
              <Route path="reassignments" element={<AdminReassignmentsPage />} />
              <Route path="sla" element={<AdminSlaPage />} />
              <Route path="inventory" element={<AdminInventoryPage />} />
              <Route path="projects" element={<AdminProjectsPage />} />
              <Route path="eligibility" element={<AdminEligibilityPage />} />
              <Route path="customers" element={<AdminCustomersPage />} />
              <Route path="invitations" element={<AdminInvitationsPage />} />
              <Route path="team" element={<AdminTeamPage />} />
              <Route path="reports" element={<AdminReportsPage />} />
              <Route path="audit-logs" element={<AdminAuditLogsPage />} />
              <Route path="messages" element={<AdminMessagesPage />} />
              <Route path="settings" element={<AdminSettingsPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>

            {/* Developer console */}
            <Route
              path="/developer"
              element={
                <RequireRole roles={['developer']}>
                  <AppShell />
                </RequireRole>
              }
            >
              <Route index element={<DeveloperOverviewPage />} />
              <Route path="users" element={<DeveloperUsersPage />} />
              <Route path="permissions" element={<DeveloperPermissionsPage />} />
              <Route path="health" element={<DeveloperHealthPage />} />
              <Route path="settings" element={<DeveloperSettingsPage />} />
              <Route path="audit-logs" element={<DeveloperAuditLogsPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>

            <Route path="*" element={<PublicNotFound />} />
            </Routes>
          </LanguageProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
