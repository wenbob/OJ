import { CircleAlert, CircleCheck, LoaderCircle, TriangleAlert } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

type ActionProps = Omit<ComponentProps<"button">, "children"> & {
  children: string;
  icon?: ReactNode;
  busy: boolean;
  busyLabel: string;
  variant?: "primary" | "secondary" | "danger" | "quiet";
};

/** The caller owns the request, retry policy and interlocks. Both labels reserve width. */
export function ActionButton({
  busy, busyLabel, icon, children, disabled, className = "", variant = "primary", type = "button", ...props
}: ActionProps) {
  return (
    <button {...props} className={`btn btn-${variant} ${className}`} type={type}
      aria-busy={busy} disabled={busy || disabled}>
      <span className="action-label">
        <span aria-hidden={busy}>{icon}{children}</span>
        <span aria-hidden={!busy}>
          {busy ? <LoaderCircle className="ui-busy" size={16} aria-hidden /> : <i className="size-4" />}
          {busyLabel}
        </span>
      </span>
    </button>
  );
}

export function ActionStatus({ state, children, id }: {
  state: "error" | "success" | "warning"; children: ReactNode; id?: string;
}) {
  const Icon = state === "success" ? CircleCheck : state === "warning" ? TriangleAlert : CircleAlert;
  return (
    <div className="action-status" id={id} data-state={state} role={state === "success" ? "status" : "alert"}>
      <Icon size={17} aria-hidden /><div className="min-w-0">{children}</div>
    </div>
  );
}
