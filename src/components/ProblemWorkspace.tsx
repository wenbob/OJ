"use client";

import Link from "next/link";
import { ArrowLeft, BookOpen, Focus, GripVertical, Lightbulb, Minimize2 } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import "./problemWorkspace.css";
import "./practiceAssistant.css";
import "./programmingFeedback.css";

type Panel = "statement" | "answer" | "results" | "assistant";
type Workspace = {
  previousSubmission?: ReactNode;
  assistant: HTMLDivElement | null;
  assistantTitle?: string;
  assistantOpened: boolean;
  actions: HTMLDivElement | null;
  feedback: HTMLDivElement | null;
  showAnswer: () => void;
  selectQuestion: (number: number) => void;
};

const Context = createContext<Workspace | null>(null);
export const useProblemWorkspace = () => useContext(Context);

// Keep the editor, AI and trial input mounted while moving between panels.
// Portals put the controls outside the scrolling editor, even for nested exam layouts.
export function WorkspaceActions({ children }: { children: ReactNode }) {
  const workspace = useProblemWorkspace();
  return workspace?.actions ? createPortal(children, workspace.actions) : children;
}

export function WorkspaceResults({ children }: { children: ReactNode }) {
  const workspace = useProblemWorkspace();
  return workspace?.feedback ? createPortal(children, workspace.feedback) : children;
}

export function WorkspaceFeedback({ title, children }: { title: string; children: ReactNode }) {
  const workspace = useProblemWorkspace();
  const result = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const target = result.current;
    const pane = target?.parentElement;
    if (!target || !pane?.classList.contains("ws-results")) return;
    // A previous long trial may still be open. Reveal only the newest result
    // within this pane, without changing focus or the document scroll offset.
    for (const other of pane.querySelectorAll(":scope > details")) {
      if (other !== target) other.removeAttribute("open");
    }
    pane.scrollTo({ top: 0 });
  }, [workspace?.feedback]);
  const content = (
    <details className="ws-feedback" ref={result} open>
      <summary>{title}</summary>
      <div>{children}</div>
    </details>
  );
  return <WorkspaceResults>{content}</WorkspaceResults>;
}

const clamp = (value: number) => Math.max(38, Math.min(62, Math.round(value)));

export function ProblemWorkspace({ accountId, role, problemId, defaultSplit = 55, assistant, previousSubmission, children }: {
  previousSubmission?: ReactNode;
  defaultSplit?: 46 | 55;
  assistant?: { title: string; returnTo: string; returnLabel?: string };
  accountId: number; role: string; problemId: number; children: ReactNode;
}) {
  const storageKey = "oj:workspace:v1:" + accountId + ":" + role;
  const [split, setSplit] = useState<number>(defaultSplit);
  const [focus, setFocus] = useState(false);
  const [assistantPane, setAssistantPane] = useState<HTMLDivElement | null>(null);
  const [opened, setOpened] = useState(false);
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  const [feedback, setFeedback] = useState<HTMLDivElement | null>(null);
  const [panel, setPanel] = useState<Panel>("statement");
  const root = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const previousProblem = useRef(problemId);
  useEffect(() => {
    if (previousProblem.current === problemId) return;
    previousProblem.current = problemId;
    const frame = requestAnimationFrame(() => {
      setPanel("statement");
      setOpened(false);
      for (const child of grid.current?.children ?? []) child.scrollTop = 0;
    });
    return () => cancelAnimationFrame(frame);
  }, [problemId]);

  const showAnswer = useCallback(() => {
    setPanel("answer");
    const aside = grid.current?.querySelector(":scope > aside");
    if (aside) aside.scrollTop = 0;
  }, []);
  const selectQuestion = useCallback((number: number) => {
    const article = grid.current?.querySelector(":scope > article");
    if (!article) return;
    const item = article.querySelector<HTMLElement>('[data-question-number="' + number + '"]');
    article.querySelector("[data-reading]")?.removeAttribute("data-reading");
    if (!item) return;
    item.setAttribute("data-reading", "");
    if (article.clientHeight > 0 && number !== 1) {
      article.scrollTop += item.getBoundingClientRect().top - article.getBoundingClientRect().top - 8;
    } else if (number === 1) article.scrollTop = 0;
  }, []);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const saved = Number(localStorage.getItem(storageKey));
        setSplit(saved >= 38 && saved <= 62 ? clamp(saved) : defaultSplit);
      } catch { /* Resizing also works with storage disabled. */ }
    });
    return () => cancelAnimationFrame(frame);
  }, [storageKey, defaultSplit]);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const top = document.querySelector(".ws-exam-top");
    const header = document.querySelector("[data-app-shell-header]");
    const roster = element.parentElement?.querySelector<HTMLElement>(":scope > .staff-practice-list");
    const viewport = window.visualViewport;
    const resize = () => {
      if (viewport?.scale === 1) element.style.setProperty("--ws-viewport", viewport.height + "px");
      else element.style.removeProperty("--ws-viewport");
      // Reveal the selected staff exercise without moving the whole page.
      const active = roster?.querySelector<HTMLElement>('[data-active="true"]');
      if (roster && active && roster.clientHeight > 0) {
        const item = active.getBoundingClientRect();
        const list = roster.getBoundingClientRect();
        if (item.top < list.top || item.bottom > list.bottom) roster.scrollTop += item.top - list.top;
      }
      // Allow long assignment banners or staff lists to scroll out of view.
      const reserved = Math.min(element.getBoundingClientRect().top + window.scrollY, window.innerHeight * 0.48);
      element.style.setProperty("--ws-offset", Math.max(reserved, top?.clientHeight ?? 0) + 12 + "px");
    };
    const observer = new ResizeObserver(resize);
    if (top) observer.observe(top);
    if (header) observer.observe(header);
    if (roster) observer.observe(roster);
    observer.observe(element);
    window.addEventListener("resize", resize);
    viewport?.addEventListener("resize", resize);
    resize();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
      viewport?.removeEventListener("resize", resize);
    };
  }, [focus, problemId]);

  useEffect(() => {
    if (!focus) return;
    const exit = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) setFocus(false);
    };
    document.addEventListener("keydown", exit);
    return () => document.removeEventListener("keydown", exit);
  }, [focus]);

  function resizeTo(value: number, save = true) {
    const next = clamp(value);
    setSplit(next);
    if (save) {
      try { localStorage.setItem(storageKey, String(next)); } catch { /* Page-only preference. */ }
    }
  }
  function drag(x: number, save: boolean) {
    const rect = grid.current?.getBoundingClientRect();
    const grip = assistant ? 22 : 16;
    if (rect && rect.width > grip) resizeTo((x - rect.left - grip / 2) * 100 / (rect.width - grip), save);
  }

  const activePanel = panel === "assistant" && !assistant ? "statement" : panel;
  const returnLabel = assistant?.returnLabel ?? "返回日常刷题";
  const panels: Panel[] = assistant ? ["statement", "answer", "assistant", "results"] : ["statement", "answer", "results"];
  const panelNames = { statement: "题面", answer: "作答", results: "结果", assistant: "AI 学习助手" };
  return (
    <Context.Provider value={{ actions, feedback, showAnswer, selectQuestion, previousSubmission,
      assistant: assistantPane, assistantTitle: assistant?.title, assistantOpened: opened }}>
      <div className="ws" ref={root} data-focus={focus} data-panel={activePanel} data-assist={assistant ? "true" : undefined} data-problem={problemId}>
        <div className="ws-toolbar">
          {assistant ? (
            <Link className="ws-back" aria-label={returnLabel} href={assistant.returnTo}>
              <ArrowLeft aria-hidden="true" size={17} /><span>{returnLabel}</span><span className="ws-number">#{problemId}</span>
            </Link>
          ) : <div className="ws-desktop"><strong>做题工作区</strong><span>#{problemId}</span></div>}
          <div className="ws-panels" role="group" aria-label="切换做题面板">
            {panels.map(key => (
              <button type="button" key={key} data-view={key} aria-label={panelNames[key]}
                aria-pressed={activePanel === key} onClick={() => {
                  if (key === "assistant") setOpened(true);
                  setPanel(key);
                }}>
                {key === "assistant" ? (
                  <><Lightbulb size={17} /><span className="ws-full-label">AI 学习助手</span><span className="ws-short-label">AI 助手</span></>
                ) : key === "statement" && assistant ? (
                  <><BookOpen size={17} />题面</>
                ) : panelNames[key]}
              </button>
            ))}
          </div>
          <button className="ws-focus" type="button" aria-pressed={focus} aria-label={focus ? "退出专注" : "专注模式"}
            onClick={() => setFocus(!focus)}>
            {focus ? <Minimize2 size={16} /> : <Focus size={16} />}
            <span>{focus ? "退出专注" : "专注模式"}</span>
          </button>
        </div>
        <div className="ws-grid" ref={grid} style={{ "--ws-left": split + "fr", "--ws-right": 100 - split + "fr" } as CSSProperties}>
          {children}
          {assistant && <div className="ws-assistant surface" ref={setAssistantPane} />}
          <div className="ws-grip" role="separator" aria-orientation="vertical" aria-label="调整题面宽度"
            aria-valuemin={38} aria-valuemax={62} aria-valuenow={split} aria-valuetext={split + "%"}
            title="拖动或按方向键调整，双击或按回车恢复默认" tabIndex={0}
            onDoubleClick={() => resizeTo(defaultSplit)}
            onKeyDown={event => {
              const target = ({ ArrowLeft: split - 1, ArrowRight: split + 1, Home: 38, End: 62, Enter: defaultSplit } as Record<string, number>)[event.key];
              if (typeof target === "number") { event.preventDefault(); resizeTo(target); }
            }}
            onPointerDown={event => {
              if (event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) drag(event.clientX, false); }}
            onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) drag(event.clientX, true); }}>
            <GripVertical size={16} />
          </div>
          <div className="ws-results" ref={setFeedback}>
            <p>运行或提交后，可在这里查看结果。</p>
          </div>
          <div className="ws-actions" ref={setActions} />
        </div>
      </div>
    </Context.Provider>
  );
}
