import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../auth/useAuth";
import { dashboardPath } from "../auth/otpProvider";

type PortalRole = "doctor" | "receptionist" | "patient";

interface RolePortalProps {
  role: PortalRole;
}

const portalDetails = {
  doctor: {
    title: "Doctor Portal",
    icon: "🩺",
    color: "#2563eb",
    description:
      "Manage patients, appointments and medical consultations.",
    features: [
      "Manage patient appointments",
      "Access assigned patient records",
      "Manage prescriptions",
    ],
  },

  receptionist: {
    title: "Receptionist Portal",
    icon: "📋",
    color: "#0d9488",
    description:
      "Manage hospital appointments and patient registrations.",
    features: [
      "Manage patient registrations",
      "Schedule appointments",
      "Manage front desk operations",
    ],
  },

  patient: {
    title: "Patient Portal",
    icon: "👤",
    color: "#7c3aed",
    description:
      "Access your healthcare services and appointments.",
    features: [
      "Book appointments",
      "View appointment status",
      "Access your medical records",
      "Manage your profile",
    ],
  },
};

export default function RolePortal({
  role,
}: RolePortalProps) {
  const { user, ready } = useAuth();

  const portal = portalDetails[role];

  if (!portal) {
    return <Navigate to="/" replace />;
  }

  if (!ready) {
    return (
      <div style={styles.loading}>
        Loading Meridian Care...
      </div>
    );
  }

  if (user) {
    return (
      <Navigate
        to={dashboardPath(user.role)}
        replace
      />
    );
  }

  return (
    <main style={styles.page}>
      <header style={styles.header}>
        <Link to="/" style={styles.brand}>
          <span style={styles.logo}>✚</span>

          <div>
            <h2 style={styles.brandTitle}>
              Meridian Care
            </h2>

            <p style={styles.brandSubtitle}>
              Connected Healthcare
            </p>
          </div>
        </Link>

        <Link to="/" style={styles.backLink}>
          ← Back to Home
        </Link>
      </header>

      <section style={styles.container}>
        <div style={styles.card}>
          <div
            style={{
              ...styles.icon,
              backgroundColor: `${portal.color}15`,
            }}
          >
            {portal.icon}
          </div>

          <span
            style={{
              ...styles.roleLabel,
              color: portal.color,
            }}
          >
            MERIDIAN CARE
          </span>

          <h1 style={styles.title}>
            {portal.title}
          </h1>

          <p style={styles.description}>
            {portal.description}
          </p>

          <div style={styles.features}>
            <h3 style={styles.featureTitle}>
              Portal Services
            </h3>

            {portal.features.map((feature) => (
              <div
                key={feature}
                style={styles.featureItem}
              >
                <span
                  style={{
                    color: portal.color,
                    fontWeight: 700,
                  }}
                >
                  ✓
                </span>

                <span>{feature}</span>
              </div>
            ))}
          </div>

          <Link
            to={`/login?role=${role}`}
            style={{
              ...styles.primaryButton,
              backgroundColor: portal.color,
            }}
          >
            Sign In →
          </Link>

          <Link
            to={`/register?role=${role}`}
            style={{
              ...styles.secondaryButton,
              borderColor: portal.color,
              color: portal.color,
            }}
          >
            Create Account
          </Link>

          <div style={styles.notice}>
            🔒{" "}
            {role === "patient"
              ? "Verify your mobile number to access your patient account."
              : "Verify your mobile number to access your hospital workspace."}
          </div>

          <p style={styles.footer}>
            Secure access • Meridian Care
          </p>
        </div>
      </section>

      <footer style={styles.pageFooter}>
        © {new Date().getFullYear()} Meridian Care.
        All rights reserved.
      </footer>
    </main>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100vh",
    background: "#f1f5f9",
    fontFamily: "Arial, sans-serif",
    color: "#172033",
    display: "flex",
    flexDirection: "column",
  },

  header: {
    background: "#ffffff",
    padding: "18px 5%",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: "16px",
    borderBottom: "1px solid #e2e8f0",
  },

  brand: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    textDecoration: "none",
    color: "#172033",
  },

  logo: {
    background: "#0d9488",
    color: "#ffffff",
    width: "46px",
    height: "46px",
    borderRadius: "12px",
    display: "grid",
    placeItems: "center",
    fontSize: "28px",
  },

  brandTitle: {
    margin: 0,
    fontSize: "21px",
  },

  brandSubtitle: {
    margin: "4px 0 0",
    fontSize: "12px",
    color: "#64748b",
  },

  backLink: {
    textDecoration: "none",
    color: "#0d9488",
    fontWeight: 600,
    fontSize: "14px",
  },

  container: {
    flex: 1,
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    padding: "40px 20px",
  },

  card: {
    width: "100%",
    maxWidth: "460px",
    background: "#ffffff",
    padding: "32px",
    borderRadius: "22px",
    boxShadow: "0 12px 40px rgba(15, 23, 42, 0.08)",
    border: "1px solid #e2e8f0",
    textAlign: "center",
    boxSizing: "border-box",
  },

  icon: {
    width: "78px",
    height: "78px",
    borderRadius: "20px",
    display: "grid",
    placeItems: "center",
    fontSize: "36px",
    margin: "0 auto 20px",
  },

  roleLabel: {
    fontSize: "12px",
    fontWeight: 700,
    letterSpacing: "2px",
  },

  title: {
    fontSize: "30px",
    margin: "12px 0",
    color: "#0f172a",
  },

  description: {
    fontSize: "14px",
    lineHeight: 1.7,
    color: "#64748b",
    marginBottom: "24px",
  },

  features: {
    background: "#f8fafc",
    borderRadius: "12px",
    padding: "20px",
    marginBottom: "24px",
    textAlign: "left",
  },

  featureTitle: {
    fontSize: "15px",
    margin: "0 0 16px",
  },

  featureItem: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    fontSize: "14px",
    color: "#475569",
    marginBottom: "12px",
  },

  primaryButton: {
    display: "block",
    color: "#ffffff",
    padding: "15px",
    borderRadius: "10px",
    textDecoration: "none",
    fontWeight: 600,
    marginBottom: "12px",
  },

  secondaryButton: {
    display: "block",
    background: "#ffffff",
    padding: "14px",
    border: "1px solid",
    borderRadius: "10px",
    textDecoration: "none",
    fontWeight: 600,
  },

  notice: {
    marginTop: "20px",
    padding: "12px",
    background: "#f8fafc",
    borderRadius: "8px",
    color: "#64748b",
    fontSize: "12px",
    lineHeight: 1.6,
  },

  footer: {
    fontSize: "12px",
    color: "#94a3b8",
    marginTop: "20px",
  },

  pageFooter: {
    textAlign: "center",
    padding: "18px",
    fontSize: "12px",
    color: "#64748b",
  },

  loading: {
    minHeight: "100vh",
    display: "grid",
    placeItems: "center",
    fontSize: "18px",
    color: "#0d9488",
  },
};