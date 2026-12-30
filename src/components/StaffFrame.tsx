"use client";

import { Fragment, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Menu, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { useAutomaticOverlay } from "@/lib/automaticOverlay";
import { isShellNavItemActive } from "@/lib/shellNavigation";
import { NavigationLink } from "./NavigationLink";
import { shellNavIcon } from "./ShellNav";
import "./staffFrame.css";

type NavItem = { group?: string; href: string; label: string };
type FrameProps = {
  preference: string;
  items: NavItem[];
  brand: ReactNode;
  account: ReactNode;
  children: ReactNode;
};

const compactQuery = "(max-width: 1199px)";

function subscribe(notify: () => void) {
  const media = window.matchMedia(compactQuery);
  media.addEventListener("change", notify);
  window.addEventListener("storage", notify);
  return () => {
    media.removeEventListener("change", notify);
    window.removeEventListener("storage", notify);
  };
}

function compactPreference(key: string) {
  try {
    const saved = localStorage.getItem(key);
    if (saved === "collapsed" || saved === "expanded") return saved === "collapsed";
  } catch { /* The default remains responsive if the browser blocks storage. */ }
  return window.matchMedia(compactQuery).matches;
}

function Navigation({ items, collapsed = false, close }: {
  items: NavItem[];
  collapsed?: boolean;
  close?: () => void;
}) {
  const path = usePathname();
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const container = nav.current;
    const active = container?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!container || !active) return;
    // Keep only the sidebar in view. scrollIntoView would also scroll the open lesson.
    const item = active.getBoundingClientRect();
    const bounds = container.getBoundingClientRect();
    if (item.bottom > bounds.bottom) container.scrollTop += item.bottom - bounds.bottom + 8;
    if (item.top < bounds.top) container.scrollTop -= bounds.top - item.top + 8;
  }, [path, collapsed]);
  return (
    <nav ref={nav} className="staff-nav" aria-label="主导航">
      {items.map(({ group, href, label }, index) => {
        const Icon = shellNavIcon(href);
        return (
          <Fragment key={href}>
            {group !== items[index - 1]?.group && <p className="staff-nav-group">{group}</p>}
            <NavigationLink
              className="staff-nav-item"
              href={href}
              aria-current={isShellNavItemActive(path, href) ? "page" : undefined}
              title={collapsed ? label : undefined}
              onNavigate={close}
              pendingLabel={`正在打开${label}`}
            >
              <Icon aria-hidden="true" size={18} strokeWidth={1.8} />
              <span className={collapsed ? "sr-only staff-nav-caption" : undefined}>{label}</span>
            </NavigationLink>
          </Fragment>
        );
      })}
    </nav>
  );
}

function NavigationDrawer({ items, close }: { items: NavItem[]; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  // Open before nav positioning and close before React detaches the dialog,
  // so the browser can return keyboard focus to the trigger.
  useLayoutEffect(() => {
    const panel = dialog.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.showModal();
    return () => {
      panel.close();
      document.body.style.overflow = overflow;
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="staff-drawer"
      aria-label="后台导航"
      onCancel={close}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}
    >
      <div className="staff-drawer-panel">
        <div className="staff-nav-top">
          <span>后台导航</span>
          <button type="button" aria-label="关闭导航" onClick={close} className="staff-nav-trigger">
            <X aria-hidden="true" size={20} />
          </button>
        </div>
        <Navigation items={items} close={close} />
      </div>
    </dialog>
  );
}

export function StaffFrame({ preference, items, brand, account, children }: FrameProps) {
  const defaultCompact = useSyncExternalStore(subscribe, () => compactPreference(preference), () => false);
  const [override, setOverride] = useState<boolean>();
  const collapsed = override ?? defaultCompact;
  const pathname = usePathname();
  const [drawerPath, setDrawerPath] = useState<string>();
  const open = drawerPath !== undefined && drawerPath === pathname;
  const visible = useAutomaticOverlay(open, 60);
  const close = () => setDrawerPath(undefined);
  if (drawerPath !== undefined && !open) setDrawerPath(undefined);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const resize = () => { if (media.matches) setDrawerPath(undefined); };
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, []);

  function toggle() {
    setOverride(!collapsed);
    try { localStorage.setItem(preference, collapsed ? "expanded" : "collapsed"); }
    catch { /* Keep this session's preference even without persistence. */ }
  }

  return (
    <div data-app-shell-root className="staff-frame" data-collapsed={collapsed}>
      <aside data-staff-sidebar aria-label="后台导航">
        <div className="staff-nav-top">
          {!collapsed && <span>快捷导航</span>}
          <button type="button" className="staff-nav-trigger" onClick={toggle}
            aria-label={collapsed ? "展开侧栏" : "收起侧栏"} aria-expanded={!collapsed}
            title={collapsed ? "展开侧栏" : "收起侧栏"}>
            {collapsed ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}
          </button>
        </div>
        <Navigation items={items} collapsed={collapsed} />
      </aside>
      <div className="staff-content">
        <header data-app-shell-header className="arena-shell-header">
          <div className="staff-header">
            <button type="button" className="staff-nav-trigger staff-menu" aria-label="打开导航"
              aria-haspopup="dialog" aria-expanded={visible} onClick={() => setDrawerPath(pathname)}>
              <Menu aria-hidden="true" size={21} />
            </button>
            {brand}
            <div className="shell-account flex items-center gap-2">{account}</div>
          </div>
        </header>
        <main className="app-stage mx-auto w-full min-w-0 max-w-7xl flex-1 px-4 py-5 md:px-6 md:py-6">
          {children}
        </main>
      </div>
      {visible && <NavigationDrawer close={close} items={items} />}
    </div>
  );
}
