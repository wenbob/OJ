"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  ArrowLeft, ArrowRight, BookOpen, BookOpenCheck, BrainCircuit, ChartNoAxesCombined, Library, Tags,
  ClipboardList, FileText, Gift, History, House, Megaphone, MessageSquare,
  Settings, Timer, Trophy, Users, type LucideIcon,
} from "lucide-react";
import { NavigationLink } from "@/components/NavigationLink";
import { isShellNavItemActive } from "@/lib/shellNavigation";

type NavItem = {
  href: string;
  label: string;
};

const navIcons: Record<string, LucideIcon> = {
  problems: BookOpen,
  practice: BookOpen,
  exams: Timer,
  submissions: History,
  "exam-submissions": FileText,
  assignments: ClipboardList,
  review: BookOpenCheck,
  leaderboard: Trophy,
  rewards: Gift,
  feedback: MessageSquare,
  announcements: Megaphone,
  users: Users,
  "ai-usage": BrainCircuit,
  learning: ChartNoAxesCombined,
  settings: Settings,
};

export function shellNavIcon(href: string) {
  if (href === "/admin/problems") return Library;
  if (href === "/admin/problem-labels") return Tags;
  return navIcons[href.split("/")[2]] ?? House;
}

export function ShellNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const update = () => {
      const left = nav.scrollLeft > 6;
      const right = nav.scrollWidth - nav.clientWidth - nav.scrollLeft > 6;
      setEdges(old => old.left === left && old.right === right ? old : { left, right });
    };
    // Keep the selected destination and keyboard focus clear of the edge buttons.
    // scrollIntoView would also move the whole document.
    const reveal = (active: HTMLElement | null) => {
      if (active && nav.clientWidth && nav.scrollWidth > nav.clientWidth) {
        const item = active.getBoundingClientRect();
        const strip = nav.getBoundingClientRect();
        if (item.left < strip.left + 40) nav.scrollLeft += item.left - strip.left - 40;
        else if (item.right > strip.right - 40) nav.scrollLeft += item.right - strip.right + 40;
      }
      update();
    };
    const revealCurrent = () => reveal(nav.querySelector<HTMLElement>("a:focus-visible")
      ?? nav.querySelector<HTMLElement>('[aria-current="page"]'));
    const revealFocus = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement && event.target.matches("a:focus-visible")) reveal(event.target);
    };
    const observer = new ResizeObserver(revealCurrent);
    observer.observe(nav);
    nav.addEventListener("focusin", revealFocus);
    nav.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      nav.removeEventListener("focusin", revealFocus);
      nav.removeEventListener("scroll", update);
    };
  }, [items, pathname]);

  function scroll(direction: number) {
    const nav = navRef.current;
    if (nav) nav.scrollBy({
      left: direction * nav.clientWidth * 0.68,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  return (
    <div className="shell-nav-strip mx-auto max-w-7xl">
      {edges.left && (
        <button type="button" aria-label="向左查看更多导航" className="shell-nav-more shell-nav-previous"
          onClick={() => scroll(-1)}>
          <ArrowLeft aria-hidden size={16} />
        </button>
      )}
      <nav aria-label="主导航" className="shell-nav-items" ref={navRef}>
        {items.map((item) => {
          const active = isShellNavItemActive(pathname, item.href);
          const Icon = shellNavIcon(item.href);
          return (
            <NavigationLink
              aria-current={active ? "page" : undefined}
              className="shell-nav-link"
              data-active={active}
              data-section-start={["/student/submissions", "/student/leaderboard", "/student/feedback"].includes(item.href) || undefined}
              href={item.href}
              key={item.href}
              pendingLabel={`正在打开${item.label}`}
            >
              <Icon aria-hidden="true" className="shell-nav-icon" size={16} strokeWidth={1.8} />
              {item.label}
            </NavigationLink>
          );
        })}
      </nav>
      {edges.right ? (
        <button
          aria-label="向右查看更多导航"
          className="shell-nav-more"
          onClick={() => scroll(1)}
          type="button"
        >
          <ArrowRight aria-hidden="true" size={16} />
        </button>
      ) : null}
    </div>
  );
}
