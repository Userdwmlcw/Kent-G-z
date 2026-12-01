"use client";

import { HardHat, Map, Megaphone, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Notice } from "@/components/ui/states";
import { errorMessage } from "@/lib/api";
import { useHydrated, useSession } from "@/lib/auth";
import { homeForRole } from "@/lib/session";

const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === "true";
const DEMO_PASSWORD = "KentGoz!2026";
const DEMO_ACCOUNTS = [
  { email: "operator@kentgoz.test", label: "Operatör", icon: Map },
  { email: "saha1.1@kentgoz.test", label: "Saha · Asfalt Ekibi 1", icon: HardHat },
  { email: "vatandas1@kentgoz.test", label: "Vatandaş", icon: Megaphone },
  { email: "admin@kentgoz.test", label: "Yönetici", icon: ShieldCheck },
];

/** Güvenli yönlendirme: yalnızca uygulama içi yollar */
function safeNext(): string | null {
  const next = new URLSearchParams(window.location.search).get("next");
  return next && next.startsWith("/") && !next.startsWith("//") ? next : null;
}

export function LoginScreen() {
  const router = useRouter();
  const { login, register } = useSession();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [kvkk, setKvkk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const hydrated = useHydrated();
  const expired = hydrated && new URLSearchParams(window.location.search).get("expired") === "1";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const session =
        mode === "login"
          ? await login(email, password)
          : await register({ fullName, email, password, kvkkConsent: true });
      router.push(safeNext() ?? homeForRole(session.user.role));
    } catch (err) {
      setError(errorMessage(err));
      setPending(false);
    }
  };

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-sm">
        <Brand subtitle="Erzurum Büyükşehir · Pilot" className="mb-8 justify-center" />
        <div className="rounded-2xl border border-border bg-surface p-6 shadow-sm">
          <Segmented
            ariaLabel="Giriş türü"
            value={mode}
            onChange={(m) => {
              setMode(m);
              setError(null);
            }}
            options={[
              { value: "login", label: "Giriş yap" },
              { value: "register", label: "Vatandaş kaydı" },
            ]}
          />
          {expired && (
            <Notice tone="warning" className="mt-4">
              Oturumunuzun süresi doldu, lütfen tekrar giriş yapın.
            </Notice>
          )}
          <form onSubmit={submit} className="mt-5 space-y-4">
            {mode === "register" && (
              <div>
                <Label htmlFor="fullName">Ad Soyad</Label>
                <Input id="fullName" autoComplete="name" required minLength={3} value={fullName} onChange={(e) => setFullName(e.target.value)} />
              </div>
            )}
            <div>
              <Label htmlFor="email">E-posta</Label>
              <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="password" hint={mode === "register" ? "En az 10 karakter, harf ve rakam" : undefined}>
                Şifre
              </Label>
              <Input
                id="password"
                type="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                required
                minLength={mode === "register" ? 10 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {mode === "register" && (
              <label className="flex items-start gap-2 text-sm text-fg-2">
                <input type="checkbox" className="mt-0.5 size-4 accent-[var(--accent)]" checked={kvkk} onChange={(e) => setKvkk(e.target.checked)} required />
                <span>
                  KVKK aydınlatma metnini okudum; bildirimlerimin konum ve fotoğraf verisinin belediye hizmetleri için işlenmesini kabul ediyorum.
                </span>
              </label>
            )}
            {error && <Notice tone="danger">{error}</Notice>}
            <Button type="submit" className="w-full" size="lg" loading={pending} disabled={mode === "register" && !kvkk}>
              {mode === "login" ? "Giriş yap" : "Hesap oluştur"}
            </Button>
          </form>
        </div>

        {DEMO_MODE && mode === "login" && (
          <div className="mt-6">
            <p className="mb-2 text-center text-xs font-medium uppercase tracking-wide text-muted">Demo hesapları</p>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map(({ email: demoEmail, label, icon: Icon }) => (
                <button
                  key={demoEmail}
                  type="button"
                  onClick={() => {
                    setEmail(demoEmail);
                    setPassword(DEMO_PASSWORD);
                  }}
                  className="flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-left text-xs font-medium text-fg-2 hover:border-accent"
                >
                  <Icon className="size-4 shrink-0 text-accent" />
                  <span className="truncate">{label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
