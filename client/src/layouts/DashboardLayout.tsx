import { useState } from "react";
import type { ReactNode } from "react";
import {
  Activity,
  AlarmClock,
  BadgeIndianRupee,
  Bell,
  CalendarDays,
  ChartNoAxesCombined,
  ClipboardList,
  FileHeart,
  HeartPulse,
  LayoutDashboard,
  LogOut,
  Menu,
  NotebookTabs,
  Pill,
  Search,
  Settings,
  ShieldCheck,
  Stethoscope,
  UserRound,
  UsersRound,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Link, Navigate, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../auth/useAuth";
import { dashboardPath } from "../auth/otpProvider";
import type { ApiRole } from "../auth/otpProvider";
import { Toast } from "../components/Toast";

interface NavItem {
  path: string;
  label: string;
  icon: LucideIcon;
}

const navigation: Record<ApiRole, NavItem[]> = {
  patient: [
    { path: "", label: "Overview", icon: LayoutDashboard },
    { path: "doctors", label: "Find a doctor", icon: Stethoscope },
    { path: "appointments", label: "Appointments", icon: CalendarDays },
    { path: "prescriptions", label: "Prescriptions", icon: Pill },
    { path: "records", label: "Medical records", icon: FileHeart },
    { path: "billing", label: "Billing", icon: BadgeIndianRupee },
    { path: "notifications", label: "Notifications", icon: Bell },
    { path: "profile", label: "Profile settings", icon: Settings },
  ],
  doctor: [
    { path: "", label: "Overview", icon: LayoutDashboard },
    { path: "appointments", label: "My appointments", icon: CalendarDays },
    { path: "patients", label: "Assigned patients", icon: UsersRound },
    { path: "prescriptions", label: "Prescriptions", icon: Pill },
    { path: "records", label: "Clinical records", icon: FileHeart },
    { path: "availability", label: "Availability", icon: AlarmClock },
    { path: "profile", label: "Profile settings", icon: Settings },
  ],
  receptionist: [
    { path: "", label: "Overview", icon: LayoutDashboard },
    { path: "appointments", label: "Appointment requests", icon: CalendarDays },
    { path: "patients", label: "Patients", icon: UsersRound },
    { path: "doctors", label: "Doctors", icon: Stethoscope },
    { path: "billing", label: "Billing", icon: BadgeIndianRupee },
    { path: "reports", label: "Daily report", icon: ChartNoAxesCombined },
    { path: "notifications", label: "Notifications", icon: Bell },
  ],
  admin: [
    { path: "", label: "Overview", icon: LayoutDashboard },
    { path: "staff", label: "Staff accounts", icon: UsersRound },
    { path: "doctors", label: "Doctors", icon: Stethoscope },
    { path: "departments", label: "Departments", icon: NotebookTabs },
    { path: "appointments", label: "Appointments", icon: CalendarDays },
    { path: "reports", label: "Hospital reports", icon: ChartNoAxesCombined },
    { path: "audit", label: "Audit logs", icon: ShieldCheck },
  ],
};

const roleNames: Record<ApiRole, string> = {
  patient: "Patient portal",
  doctor: "Doctor workspace",
  receptionist: "Front desk",
  admin: "Administration",
};

export function DashboardLayout() {
  const { user, ready, restoreError, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { role: routeRole } = useParams();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: "success" | "error" } | null>(null);

  if (!ready) return <main className="auth-page" role="status">Checking your session…</main>;
  if (restoreError) {
    return <Navigate to="/login" replace state={{ notice: restoreError }} />;
  }
  if (!user) return <Navigate to="/login" replace />;
  if (routeRole !== user.role) {
    return <Navigate to={dashboardPath(user.role)} replace />;
  }
  const basePath = dashboardPath(user.role);
  const activeSection = location.pathname.split("/")[3] ?? "";
  const roleNavigation = navigation[user.role];
  const visibleNavigation =
    (user.role === "doctor" || user.role === "receptionist")
      ? [...roleNavigation, { path: "patient-approvals", label: "Patient registrations", icon: ShieldCheck }]
      : roleNavigation;
  const activeItem = visibleNavigation.find((item) => item.path === activeSection);

  async function handleSignOut() {
    try {
      await signOut();
      navigate("/login", { replace: true });
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : "Unable to sign out.",
        tone: "error",
      });
    }
  }

  const closeNav = () => setSidebarOpen(false);

  return (
    <div className="portal-shell">
      {sidebarOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={closeNav} />}
      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
        <Link to={basePath} className="sidebar-brand" onClick={closeNav}>
          <span className="sidebar-mark"><HeartPulse size={22} /></span>
          <span>Meridian<span>Care</span></span>
        </Link>
        <div className="workspace-label">{roleNames[user.role]}</div>
        <nav className="sidebar-nav" aria-label="Main navigation">
          {visibleNavigation.map(({ path, label, icon: Icon }) => (
            <Link
              key={path || "overview"}
              to={path ? `${basePath}/${path}` : basePath}
              onClick={closeNav}
              className={`nav-link ${path === activeSection ? "nav-active" : ""}`}
              aria-current={path === activeSection ? "page" : undefined}
            >
              <Icon size={18} strokeWidth={1.8} />
              <span>{label}</span>
            </Link>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-help">
            <div className="help-icon"><Activity size={17} /></div>
            <div><strong>Here for your health</strong><span>Care that moves with you.</span></div>
          </div>
          <button type="button" className="logout-link" onClick={handleSignOut}>
            <LogOut size={18} /> Sign out
          </button>
        </div>
      </aside>

      <div className="portal-main">
        <header className="topbar">
          <button className="menu-toggle" onClick={() => setSidebarOpen((open) => !open)} aria-label={sidebarOpen ? "Close menu" : "Open menu"}>
            {sidebarOpen ? <X size={21} /> : <Menu size={21} />}
          </button>
          <div className="topbar-title">
            <span className="topbar-kicker">{roleNames[user.role]}</span>
            <strong>{activeItem?.label ?? "Overview"}</strong>
          </div>
          <div className="topbar-actions">
            <Link to={`${basePath}/notifications`} className="topbar-icon" aria-label="Notifications"><Bell size={19} /></Link>
            <Link to={`${basePath}/profile`} className="topbar-user">
              <span className="avatar">{user.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span>
              <span className="topbar-user-name"><strong>{user.name}</strong><small>{user.role}</small></span>
            </Link>
          </div>
        </header>
        <main className="workspace">
          <Outlet context={{ showToast: (message: string, tone: "success" | "error" = "success") => setToast({ message, tone }) }} />
        </main>
      </div>
      {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
    </div>
  );
}

export type WorkspaceOutlet = {
  showToast: (message: string, tone?: "success" | "error") => void;
};

export function QuickSearchIcon({ children }: { children?: ReactNode }) {
  return <span className="quick-search"><Search size={16} />{children}</span>;
}

export function PageIcon({ children }: { children?: ReactNode }) {
  return <span className="page-icon">{children ?? <ClipboardList size={20} />}</span>;
}

export function UserIcon() {
  return <UserRound size={17} />;
}
