"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { AlertTriangle, ListChecks } from "lucide-react";
import { useAutomaticOverlay } from "@/lib/automaticOverlay";
import "./management.css";

type Confirmation = {
  title: string;
  details: string;
  objects?: string[];
  action: string;
  destructive?: boolean;
};

function ConfirmationDialog({ request, finish }: {
  request: Confirmation;
  finish: (yes: boolean) => void;
}) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const granted = useAutomaticOverlay(true, 90);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog || !granted) return;
    const previous = document.activeElement;
    const previousScroll = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = "hidden";
    dialog.querySelector("button")?.focus({ preventScroll: true });
    return () => {
      dialog.close();
      document.body.style.overflow = previousScroll;
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [granted]);

  const Icon = request.destructive ? AlertTriangle : ListChecks;
  return (
    <dialog ref={ref} aria-labelledby={id} aria-describedby={id + "-detail"}
      className="dialog-sheet manage-confirm"
      onCancel={(event) => { event.preventDefault(); finish(false); }}>
      <header className="flex items-start gap-3">
        <Icon aria-hidden className={request.destructive ? "mt-1 shrink-0 text-rose-700" : "mt-1 shrink-0 text-steel"} size={20} />
        <h2 id={id} className="font-bold">{request.title}</h2>
      </header>
      <div className="dialog-scroll">
        <p id={id + "-detail"} className="text-sm leading-6 text-ink-700">{request.details}</p>
        {request.objects?.length ? (
          <ul className="mt-3 grid gap-1 rounded-lg bg-black/[.035] p-3 text-sm">
            {request.objects.map((name, i) => <li key={i}>{name}</li>)}
          </ul>
        ) : null}
      </div>
      <footer className="flex flex-wrap justify-end gap-3">
        <button className="btn btn-secondary" type="button" onClick={() => finish(false)}>取消</button>
        <button className={request.destructive ? "btn btn-danger" : "btn btn-primary"}
          type="button" onClick={() => finish(true)}>{request.action}</button>
      </footer>
    </dialog>
  );
}

/** Only an explicit confirmation resolves to true. Abandoning the page cancels the mutation. */
export function useManagementConfirm() {
  const [request, setRequest] = useState<Confirmation | null>(null);
  const resolve = useRef<((yes: boolean) => void) | null>(null);
  useEffect(() => () => {
    resolve.current?.(false);
    resolve.current = null;
  }, []);

  function confirmAction(options: Confirmation) {
    if (resolve.current) return Promise.resolve(false);
    return new Promise<boolean>((done) => {
      resolve.current = done;
      setRequest(options);
    });
  }

  function finish(yes: boolean) {
    const done = resolve.current;
    resolve.current = null;
    setRequest(null);
    done?.(yes);
  }

  return {
    confirmAction,
    confirmation: request ? <ConfirmationDialog request={request} finish={finish} /> : null,
  };
}
