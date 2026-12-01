"use client";

import { FileText, LogOut, Megaphone, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { Segmented } from "@/components/ui/segmented";
import { useHydrated, useSession } from "@/lib/auth";
import { MyReports } from "./my-reports";
import { ReportWizard } from "./report-wizard";
import { TrackPanel } from "./track-panel";

type Tab = "report" | "track" | "mine";

export function CitizenPortal() {
  const hydrated = useHydrated();
  const { session, logout } = useSession();
  const [tab, setTab] = useState<Tab>("report");
  const [trackCode, setTrackCode] = useState<string | null>(null);

  const openTrack = (code: string) => {
    setTrackCode(code);
    setTab("track");
  };

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-border bg-surface/90 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-4 py-2.5">
          <Brand subtitle="Vatandaş Bildirim Portalı" />
          <div className="flex items-center gap-2">
            <ThemeToggle />
            {hydrated && session ? (
              <button
                type="button"
                onClick={logout}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-fg-2"
                title="Çıkış yap"
              >
                <span className="max-w-24 truncate">{session.user.fullName.split(" ")[0]}</span>
                <LogOut className="size-3.5" />
              </button>
            ) : (
              <Link href="/giris?next=/vatandas" className="inline-flex h-9 items-center rounded-lg bg-accent px-3 text-xs font-semibold text-accent-fg">
                Giriş
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 pb-16 pt-4">
        <Segmented<Tab>
          ariaLabel="Portal bölümleri"
          value={tab}
          onChange={setTab}
          className="mb-5"
          options={[
            { value: "report", label: <><Megaphone className="size-4" /> Bildir</> },
            { value: "track", label: <><Search className="size-4" /> Takip et</> },
            { value: "mine", label: <><FileText className="size-4" /> Bildirimlerim</> },
          ]}
        />
        <div className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-6">
          {tab === "report" && <ReportWizard onTrack={openTrack} />}
          {tab === "track" && <TrackPanel key={trackCode ?? "empty"} initialCode={trackCode} />}
          {tab === "mine" && <MyReports onOpen={openTrack} onNew={() => setTab("report")} />}
        </div>
        <p className="mt-4 text-center text-xs text-muted">
          Acil durumlarda (yangın, yaralanmalı kaza) lütfen <strong>112</strong>&apos;yi arayın.
        </p>
      </main>
    </div>
  );
}
