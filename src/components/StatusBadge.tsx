import { statusClassName } from "@/lib/status";
import { UiBadge } from "@/components/UiBadge";

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return (
    <UiBadge
      className={`min-w-[7.75rem] ${statusClassName(status)}`}
    >
      {label ?? status}
    </UiBadge>
  );
}
