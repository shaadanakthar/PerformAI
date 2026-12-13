"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, Check, CheckCheck } from "lucide-react";
import { apiFetch } from "@/lib/api";

interface NotifItem {
  id: number;
  title: string;
  message: string;
  category: string;
  link_path?: string | null;
  is_read: boolean;
  created_at: string;
}

export function NotificationBell({ theme = "student" }: { theme?: "student" | "teacher" }) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotifItem[]>([]);
  const [unread, setUnread] = useState(0);

  const load = async () => {
    try {
      const res = await apiFetch<{ unread_count: number; items: NotifItem[] }>("/notifications");
      setItems(res.items || []);
      setUnread(res.unread_count || 0);
    } catch {
      // ignore if unauthenticated
    }
  };

  useEffect(() => {
    load();
    const onFocus = () => {
      load();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        load();
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [open]);

  const markRead = async (n: NotifItem) => {
    if (!n.is_read) {
      try {
        await apiFetch(`/notifications/${n.id}/read`, { method: "POST" });
        setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)));
        setUnread((u) => Math.max(0, u - 1));
      } catch {
        // ignore
      }
    }
    setOpen(false);
    if (n.link_path) {
      router.push(n.link_path);
    }
  };

  const markAllRead = async () => {
    try {
      await apiFetch("/notifications/read-all", { method: "POST" });
      setItems((prev) => prev.map((x) => ({ ...x, is_read: true })));
      setUnread(0);
    } catch {
      // ignore
    }
  };

  const isStudent = theme === "student";
  const badgeClass = isStudent ? "bg-[#FF7A59] text-[#0F1B3D]" : "bg-[#F4B223] text-[#072A33]";
  const panelClass = isStudent
    ? "bg-[#F6EEDC] text-[#0F1B3D] border-[#0F1B3D]/15 shadow-lg"
    : "bg-[#0C3A46] text-[#FBF6E9] border-[#1F5563] shadow-2xl";
  const buttonClass = isStudent
    ? "relative inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#F6EEDC]/[0.16] bg-[#162652] text-[#F6EEDC] transition-colors duration-150 hover:bg-[#1E3166] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A59] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0F1B3D]"
    : "relative inline-flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-white hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-white/40";

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) load();
        }}
        aria-expanded={open}
        aria-label={`Notifications (${unread} unread)`}
        className={buttonClass}
      >
        <Bell className={isStudent ? "h-4 w-4" : "h-5 w-5"} strokeWidth={1.5} />
        {unread > 0 && (
          <span
            className={`font-mono tabular-nums absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[11px] font-bold ${badgeClass}`}
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          className={`absolute right-0 z-50 mt-2 w-80 sm:w-96 rounded-2xl border p-4 ${panelClass}`}
          role="dialog"
          aria-label="Notification Center"
        >
          <div className="mb-3 flex items-center justify-between border-b border-current/10 pb-2.5">
            <h3 className="text-sm font-semibold">Notifications</h3>
            {unread > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="inline-flex items-center gap-1 rounded text-xs font-medium opacity-80 hover:opacity-100 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
              >
                <CheckCheck className="h-3.5 w-3.5" strokeWidth={1.5} />
                Mark all read
              </button>
            )}
          </div>
          <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {items.length === 0 ? (
              <p className="py-6 text-center text-xs opacity-70">You are all caught up.</p>
            ) : (
              items.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => markRead(n)}
                  className={`w-full rounded-xl p-3 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current ${
                    n.is_read
                      ? "opacity-75 hover:opacity-100 bg-black/5"
                      : isStudent
                      ? "bg-white border border-[#FF7A59]/40"
                      : "bg-[#072A33] border border-[#F4B223]/40"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-semibold">{n.title}</span>
                    {!n.is_read && <Check className="h-3.5 w-3.5 shrink-0 opacity-60" strokeWidth={1.5} />}
                  </div>
                  <p className="mt-1 text-xs opacity-80 leading-relaxed">{n.message}</p>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
