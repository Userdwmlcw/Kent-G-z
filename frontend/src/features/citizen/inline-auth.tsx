"use client";

import { LogIn } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Notice } from "@/components/ui/states";
import { errorMessage } from "@/lib/api";
import { useSession } from "@/lib/auth";

/** Bildirim formunu bırakmadan giriş / kayıt (form verisi korunur) */
export function InlineAuth() {
  const { login, register } = useSession();
  const [mode, setMode] = useState<"login" | "register">("register");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [kvkk, setKvkk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      if (mode === "login") await login(email, password);
      else await register({ fullName, email, password, kvkkConsent: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-border bg-surface-2 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-fg">
        <LogIn className="size-4 text-accent" /> Göndermek için giriş yapın
      </p>
      <p className="text-xs text-muted">
        Hesap, bildiriminizin durumunu size iletebilmemiz ve kötüye kullanımı önlemek için gereklidir. Girdiğiniz bilgiler korunur.
      </p>
      <Segmented
        ariaLabel="Hesap"
        value={mode}
        onChange={setMode}
        options={[
          { value: "register", label: "Kayıt ol" },
          { value: "login", label: "Giriş yap" },
        ]}
      />
      {mode === "register" && (
        <div>
          <Label htmlFor="ia-name">Ad Soyad</Label>
          <Input id="ia-name" required minLength={3} autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </div>
      )}
      <div>
        <Label htmlFor="ia-email">E-posta</Label>
        <Input id="ia-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <div>
        <Label htmlFor="ia-pass" hint={mode === "register" ? "En az 10 karakter, harf + rakam" : undefined}>
          Şifre
        </Label>
        <Input
          id="ia-pass"
          type="password"
          required
          minLength={mode === "register" ? 10 : 1}
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      {mode === "register" && (
        <label className="flex items-start gap-2 text-xs text-fg-2">
          <input type="checkbox" className="mt-0.5 size-4 accent-[var(--accent)]" checked={kvkk} onChange={(e) => setKvkk(e.target.checked)} required />
          KVKK aydınlatma metnini okudum, konum ve fotoğraf verimin bildirimin çözümü için işlenmesini kabul ediyorum.
        </label>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      <Button type="submit" className="w-full" loading={pending} disabled={mode === "register" && !kvkk}>
        {mode === "register" ? "Kayıt ol ve devam et" : "Giriş yap ve devam et"}
      </Button>
    </form>
  );
}
