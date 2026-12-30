"use client";

import Editor, { loader, type Monaco } from "@monaco-editor/react";
import { useEffect, useState } from "react";
import { version } from "monaco-editor/package.json";

const vs = "/vendor/monaco/" + version + "/vs";
type AmdLoader = {
  config: (config: { paths: { vs: string } }) => void;
  (modules: string[], resolve: (module: Monaco | { m: Monaco }) => void, reject: () => void): void;
};
function isAmdLoader(value: unknown): value is AmdLoader {
  return typeof value === "function" && "config" in value && typeof value.config === "function";
}

let localEditor: Promise<void> | undefined;

// Load the AMD entry ourselves. The wrapper's cancelable loader leaves an
// unhandled rejection if a script fails, even if its caller catches the error.
function loadEditor() {
  if (localEditor) return localEditor;
  localEditor = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = vs + "/loader.js";
    script.onerror = () => reject(new Error("编辑器加载失败"));
    script.onload = () => {
      try {
        const amd: unknown = Reflect.get(window, "require");
        if (!isAmdLoader(amd)) return reject(new Error("编辑器初始化失败"));
        amd.config({ paths: { vs } });
        amd(["vs/editor/editor.main"], module => {
          const monaco = "m" in module ? module.m : module;
          if (!monaco?.editor) return reject(new Error("编辑器资源不完整"));
          loader.config({ monaco, paths: { vs } });
          resolve();
        }, () => reject(new Error("编辑器模块加载失败")));
      } catch (error) { reject(error); }
    };
    document.head.appendChild(script);
  });
  return localEditor;
}

export type CodeEditorProps = {
  value: string;
  onChange: (value: string) => void;
  language?: string;
  height?: string;
  readOnly?: boolean;
};

const defaultFontSize = 14;
const minFontSize = 12;
const maxFontSize = 26;
const fontSizeStorageKey = "oj-code-editor-font-size";

function readInitialFontSize() {
  if (typeof window === "undefined") return defaultFontSize;

  try {
    const rawValue = window.localStorage.getItem(fontSizeStorageKey);
    if (rawValue === null) return defaultFontSize;
    const savedValue = Number(rawValue);
    if (!Number.isFinite(savedValue)) return defaultFontSize;
    return Math.min(maxFontSize, Math.max(minFontSize, savedValue));
  } catch {
    return defaultFontSize;
  }
}

export default function CodeEditor({
  value,
  onChange,
  language = "cpp",
  height = "460px",
  readOnly = false,
}: CodeEditorProps) {
  const [fontSize, setFontSize] = useState(readInitialFontSize);

  const [state, setState] = useState<"loading" | "ready" | "fallback">("loading");
  useEffect(() => {
    let active = true;
    const fail = () => {
      if (active) setState(current => current === "loading" ? "fallback" : current);
    };
    const timer = window.setTimeout(fail, 10000);
    loadEditor().then(() => {
      if (active) setState(current => current === "loading" ? "ready" : current);
    }).catch(fail);
    return () => { active = false; window.clearTimeout(timer); };
  }, []);

  function updateFontSize(nextFontSize: number) {
    const safeFontSize = Math.min(
      maxFontSize,
      Math.max(minFontSize, nextFontSize),
    );
    setFontSize(safeFontSize);
    try { window.localStorage.setItem(fontSizeStorageKey, String(safeFontSize)); } catch { /* 字号仍在本页生效。 */ }
  }

  return (
    <div className="overflow-hidden rounded-[9px] border border-ink-950/15 bg-[#1e1e1e]">
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-white/10 bg-[#172833] px-2 py-1 text-[13px] font-semibold tabular-nums text-stone-100">
        <span>代码字号：{fontSize}px</span>
        <div role="group" aria-label="代码字号" className="flex items-center gap-1">
          <button
            aria-label="减小代码字号"
            className="min-h-9 min-w-9 rounded-md border border-white/50 bg-white/5 px-2 text-sm font-semibold text-white hover:enabled:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white disabled:opacity-55 pointer-coarse:min-h-11 pointer-coarse:min-w-11 motion-safe:transition-colors motion-safe:duration-150"
            disabled={fontSize <= minFontSize}
            onClick={() => updateFontSize(fontSize - 1)}
            type="button"
          >
            A-
          </button>
          <button
            className="min-h-9 min-w-9 rounded-md border border-white/50 bg-white/5 px-2 text-[13px] font-semibold text-white hover:enabled:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white disabled:opacity-55 pointer-coarse:min-h-11 pointer-coarse:min-w-11 motion-safe:transition-colors motion-safe:duration-150"
            disabled={fontSize === defaultFontSize}
            onClick={() => updateFontSize(defaultFontSize)}
            type="button"
          >
            默认
          </button>
          <button
            aria-label="增大代码字号"
            className="min-h-9 min-w-9 rounded-md border border-white/50 bg-white/5 px-2 text-sm font-semibold text-white hover:enabled:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white disabled:opacity-55 pointer-coarse:min-h-11 pointer-coarse:min-w-11 motion-safe:transition-colors motion-safe:duration-150"
            disabled={fontSize >= maxFontSize}
            onClick={() => updateFontSize(fontSize + 1)}
            type="button"
          >
            A+
          </button>
        </div>
      </div>
      {state === "fallback" ? (
        <>
          <p className="bg-amber-50 p-2 text-xs text-amber-900" role="status">编辑器未能加载，已保留当前内容。可直接在基础输入框继续作答，无需刷新。</p>
          <textarea className="block w-full resize-y bg-[#1e1e1e] p-3 font-mono text-stone-100"
            aria-label="基础代码输入" spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off"
            style={{ height, fontSize }} value={value} onChange={event => onChange(event.target.value)} readOnly={readOnly} />
        </>
      ) : state === "loading" ? (
        <div className="grid place-items-center text-sm text-stone-300" style={{ height }}>编辑器加载中…</div>
      ) : <Editor
        height={height}
        language={language}
        loading={
          <div className="flex h-full min-h-80 items-center justify-center bg-[#1e1e1e] text-sm font-semibold text-stone-300">
            编辑器加载中...
          </div>
        }
        onChange={(nextValue) => onChange(nextValue ?? "")}
        options={{
          ariaLabel: "Editor content",
          fontSize,
          readOnly,
          fontFamily: "Consolas, Monaco, 'Courier New', monospace",
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          automaticLayout: true,
          tabSize: 4,
          insertSpaces: true,
          detectIndentation: false,
          autoIndent: "advanced",
          formatOnType: true,
          formatOnPaste: true,
          quickSuggestions: false,
          suggestOnTriggerCharacters: false,
          acceptSuggestionOnCommitCharacter: false,
          acceptSuggestionOnEnter: "off",
          tabCompletion: "off",
          wordBasedSuggestions: "off",
          inlineSuggest: { enabled: false },
          parameterHints: { enabled: false },
          autoClosingBrackets: "always",
          autoClosingQuotes: "always",
          bracketPairColorization: {
            enabled: true,
          },
          guides: {
            bracketPairs: true,
            indentation: true,
          },
          lineNumbers: "on",
          roundedSelection: false,
          cursorStyle: "line",
          wordWrap: "on",
          folding: true,
        }}
        theme="vs-dark"
        value={value}
      />}
    </div>
  );
}
