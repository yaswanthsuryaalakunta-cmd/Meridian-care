import {
  HeartPulse,
  Stethoscope,
  ClipboardList,
  UserRound,
  ArrowRight,
  ShieldCheck,
} from "lucide-react";

import { useNavigate } from "react-router-dom";
import "./PortalSelection.css";

const portals = [
  {
    role: "doctor",
    title: "Doctor Portal",
    description:
      "Manage patients, consultations, prescriptions and availability.",
    icon: Stethoscope,
    color: "doctor",
  },
  {
    role: "receptionist",
    title: "Receptionist Portal",
    description:
      "Manage appointments, patient registration, check-ins and billing.",
    icon: ClipboardList,
    color: "receptionist",
  },
  {
    role: "patient",
    title: "Patient Portal",
    description:
      "Book appointments, view prescriptions and access medical records.",
    icon: UserRound,
    color: "patient",
  },
];

export default function PortalSelection() {
  const navigate = useNavigate();

  return (
    <div className="portal-container">
      <header className="portal-header">
        <HeartPulse size={36} />

        <div>
          <h2>Meridian Care</h2>
          <span>Hospital Management System</span>
        </div>
      </header>

      <main className="portal-main">
        <div className="portal-heading">
          <span className="portal-tag">
            CONNECTED HEALTHCARE
          </span>

          <h1>Welcome to Meridian Care</h1>

          <p>Select your portal to continue</p>
        </div>

        <div className="portal-grid">
          {portals.map((portal) => {
            const Icon = portal.icon;

            return (
              <article
                className={`portal-card ${portal.color}`}
                key={portal.role}
              >
                <div className="portal-icon">
                  <Icon size={36} />
                </div>

                <h2>{portal.title}</h2>

                <p>{portal.description}</p>

                <button
                  onClick={() =>
                    navigate(`/${portal.role}`)
                  }
                >
                  Continue
                  <ArrowRight size={18} />
                </button>
              </article>
            );
          })}
        </div>

        <div className="portal-security">
          <ShieldCheck size={20} />
          Secure and role-based access
        </div>
      </main>

      <footer className="portal-footer">
        © {new Date().getFullYear()} Meridian Care.
        All rights reserved.
      </footer>
    </div>
  );
}