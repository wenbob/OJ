import type { ReactNode } from "react";
import { PageHeading } from "@/components/PageHeading";

type Props = {
  kind: "practice" | "exam";
  title: string;
  meta?: ReactNode;
  action?: ReactNode;
  label: string;
  children: ReactNode;
};

// Keep the same reading order on a phone: heading, optional action, then views.
export function CollectionHeading({ kind, title, meta, action, label, children }: Props) {
  return (
    <header className="collection-heading">
      <div className="collection-identity">
        <PageHeading kind={kind}>{title}</PageHeading>
        {meta && <span className="collection-meta">{meta}</span>}
      </div>
      {action && <div className="collection-action">{action}</div>}
      <nav aria-label={label} className="view-switch">{children}</nav>
    </header>
  );
}
