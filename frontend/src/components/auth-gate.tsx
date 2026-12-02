import { LogIn, ShieldAlert } from "lucide-react";
import { Link } from "react-router";
import { useEffect, useState, type ReactNode } from "react";
import { refreshSession } from "@/lib/api";
import { useHydrated, useSession } from "@/lib/auth";
import { homeForRole } from "@/lib/session";
import type { UserRole } from "@/lib/types";
import { Brand } from "./brand";
import { Button } from "./ui/button";

/** Ekranı yalnızca belirtilen rollere açar; oturum yoksa giriş, yanlış rolde yönlendirme önerir */
export function AuthGate({ roles, next, children }: { roles: UserRole[]; next: string; children: ReactNode }) {
  const hydrated = useHydrated();
  const { session, logout } = useSession();
  // Yeni sekmede sessionStorage boştur; httpOnly yenileme çereziyle oturum sessizce geri yüklenir
  const [restoring, setRestoring] = useState(() => !session);
  useEffect(() => {
    if (session) return;
    let cancelled = false;
    void refreshSession().finally(() => {
      if (!cancelled) setRestoring(false);
    });
    return () => {
      cancelled = true;
    };
  }, [session]);

  if (!hydrated || (!session && restoring)) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <span className="size-6 animate-spin rounded-full border-2 border-accent border-t-transparent" aria-label="Yükleniyor" />
      </div>
    );
  }

  if (!session || !roles.includes(session.user.role)) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-4">
        <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 text-center shadow-sm">
          <Brand className="justify-center" />
          <div className="mx-auto mt-6 flex size-12 items-center justify-center rounded-full bg-accent-soft text-accent">
            {session ? <ShieldAlert className="size-6" /> : <LogIn className="size-6" />}
          </div>
          <h1 className="mt-3 text-lg font-semibold text-fg">{session ? "Bu ekrana erişiminiz yok" : "Giriş yapmanız gerekiyor"}</h1>
          <p className="mt-1 text-sm text-muted">
            {session
              ? `${session.user.fullName} hesabı bu ekran için yetkili değil.`
              : "Bu ekran belediye personeline açıktır. Lütfen hesabınızla giriş yapın."}
          </p>
          <div className="mt-5 flex flex-col gap-2">
            {session ? (
              <>
                <Link to={homeForRole(session.user.role)}>
                  <Button className="w-full">Kendi ekranıma git</Button>
                </Link>
                <Button variant="secondary" onClick={logout}>
                  Farklı hesapla giriş
                </Button>
              </>
            ) : (
              <Link to={`/giris?next=${encodeURIComponent(next)}`}>
                <Button className="w-full">Giriş yap</Button>
              </Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
