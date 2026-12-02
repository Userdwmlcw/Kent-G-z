"use client";

import { LogOut } from "lucide-react";
import { useSession } from "@/lib/auth";
import { Brand } from "./brand";
import { OpsNav } from "./ops-nav";
import { ThemeToggle } from "./theme-toggle";

/** Merkez ekranlarının ortak üst çubuğu */
export function OpsHeader({ subtitle }: { subtitle: string }) {
  const { session, logout } = useSession();
  return (
    <header className="flex items-center gap-3 border-b border-border bg-surface px-3 py-2 sm:px-4">
      <Brand subtitle={subtitle} />
      <OpsNav />
      <div className="ml-auto flex items-center gap-2">
        <ThemeToggle />
        <div className="hidden text-right leading-tight sm:block">
          <p className="text-xs font-semibold text-fg">{session?.user.fullName}</p>
          <p className="text-[10px] text-muted">{session?.user.department?.name ?? "Koordinasyon Merkezi"}</p>
        </div>
        <button
          type="button"
          onClick={logout}
          aria-label="Çıkış yap"
          className="inline-flex size-9 items-center justify-center rounded-lg text-muted hover:bg-surface-3 hover:text-fg"
        >
          <LogOut className="size-4" />
        </button>
      </div>
    </header>
  );
}
