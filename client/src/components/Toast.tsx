import { useEffect } from "react";
import { CheckCircle2, CircleAlert, X } from "lucide-react";

export function Toast({
  message,
  tone,
  onClose,
}: {
  message: string;
  tone: "success" | "error";
  onClose: () => void;
}) {
  useEffect(() => {
    const timer = window.setTimeout(onClose, 4500);
    return () => window.clearTimeout(timer);
  }, [message, onClose]);

  const Icon = tone === "success" ? CheckCircle2 : CircleAlert;
  return (
    <div className={`toast toast-${tone}`} role={tone === "error" ? "alert" : "status"}>
      <Icon size={19} />
      <span>{message}</span>
      <button onClick={onClose} aria-label="Dismiss notification"><X size={17} /></button>
    </div>
  );
}
