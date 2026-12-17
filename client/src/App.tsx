import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  Outlet,
} from "react-router-dom";

import { useAuth } from "./auth/useAuth";
import { AuthPage } from "./auth/AuthPage";

import PortalSelection from "./pages/PortalSelection";
import RolePortal from "./pages/RolePortal";

import { DashboardLayout } from "./layouts/DashboardLayout";
import { WorkspacePage } from "./pages/WorkspacePage";
import { PatientApprovals } from "./pages/PatientApprovals";
import { dashboardPath } from "./auth/otpProvider";

import "./App.css";

type Role =
  | "doctor"
  | "receptionist"
  | "patient"
  | "admin";

// Authentication protection
function ProtectedRoute() {
  const { user } = useAuth();

  if (!user) {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
}

// Role-based access protection
function RoleGuard({
  allowedRoles,
}: {
  allowedRoles: Role[];
}) {
  const { user } = useAuth();

  if (!user) {
    return <Navigate to="/" replace />;
  }

  if (!allowedRoles.includes(user.role)) {
    return <Navigate to={dashboardPath(user.role)} replace />;
  }

  return <Outlet />;
}

// Main application
export default function App() {
  return (
    <BrowserRouter>
      <Routes>

        {/* Common Landing Page */}
        <Route
          path="/"
          element={<PortalSelection />}
        />

        {/* Doctor Portal */}
        <Route
          path="/doctor"
          element={<RolePortal role="doctor" />}
        />

        {/* Receptionist Portal */}
        <Route
          path="/receptionist"
          element={<RolePortal role="receptionist" />}
        />

        {/* Patient Portal */}
        <Route
          path="/patient"
          element={<RolePortal role="patient" />}
        />

        {/* Existing Authentication Page */}
        <Route
          path="/login"
          element={<AuthPage />}
        />

        {/* Existing Registration Page */}
        <Route
          path="/register"
          element={<AuthPage />}
        />

        {/* Protected Dashboard */}
        <Route element={<ProtectedRoute />}>

          <Route path="/:role/dashboard" element={<DashboardLayout />}>

            {/* Dashboard Home */}
            <Route
              index
              element={
                <WorkspacePage section="overview" />
              }
            />

            {/* Appointments */}
            <Route
              path="appointments"
              element={
                <WorkspacePage section="appointments" />
              }
            />

            {/* Notifications */}
            <Route
              path="notifications"
              element={
                <WorkspacePage section="notifications" />
              }
            />

            {/* Profile */}
            <Route
              path="profile"
              element={
                <WorkspacePage section="profile" />
              }
            />

            {/* Doctors and Billing */}
            <Route
              element={
                <RoleGuard
                  allowedRoles={[
                    "patient",
                    "receptionist",
                    "admin",
                  ]}
                />
              }
            >
              <Route
                path="doctors"
                element={
                  <WorkspacePage section="doctors" />
                }
              />

              <Route
                path="billing"
                element={
                  <WorkspacePage section="billing" />
                }
              />
            </Route>

            {/* Patient Directory */}
            <Route
              element={
                <RoleGuard
                  allowedRoles={[
                    "doctor",
                    "receptionist",
                    "admin",
                  ]}
                />
              }
            >
              <Route
                path="patients"
                element={
                  <WorkspacePage section="patients" />
                }
              />

              <Route
                element={
                  <RoleGuard allowedRoles={["doctor", "receptionist"]} />
                }
              >
                <Route
                  path="patient-approvals"
                  element={<PatientApprovals />}
                />
              </Route>

            </Route>

            {/* Prescriptions and Medical Records */}
            <Route
              element={
                <RoleGuard
                  allowedRoles={[
                    "doctor",
                    "patient",
                  ]}
                />
              }
            >
              <Route
                path="prescriptions"
                element={
                  <WorkspacePage section="prescriptions" />
                }
              />

              <Route
                path="records"
                element={
                  <WorkspacePage section="records" />
                }
              />
            </Route>

            {/* Doctor Availability */}
            <Route
              element={
                <RoleGuard allowedRoles={["doctor"]} />
              }
            >
              <Route
                path="availability"
                element={
                  <WorkspacePage section="availability" />
                }
              />
            </Route>

            {/* Hospital Reports */}
            <Route
              element={
                <RoleGuard
                  allowedRoles={[
                    "receptionist",
                    "admin",
                  ]}
                />
              }
            >
              <Route
                path="reports"
                element={
                  <WorkspacePage section="reports" />
                }
              />
            </Route>

            {/* Admin Routes */}
            <Route
              element={
                <RoleGuard allowedRoles={["admin"]} />
              }
            >
              <Route
                path="staff"
                element={
                  <WorkspacePage section="staff" />
                }
              />

              <Route
                path="departments"
                element={
                  <WorkspacePage section="departments" />
                }
              />

              <Route
                path="audit"
                element={
                  <WorkspacePage section="audit" />
                }
              />
            </Route>

            {/* Invalid Dashboard Route */}
            <Route
              path="*"
              element={
                <Navigate to="/dashboard" replace />
              }
            />

          </Route>

          <Route path="/dashboard/*" element={<DashboardLayout />} />
        </Route>

        {/* Invalid URL */}
        <Route
          path="*"
          element={<Navigate to="/" replace />}
        />

      </Routes>
    </BrowserRouter>
  );
}