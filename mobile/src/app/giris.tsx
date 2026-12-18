import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, View } from "react-native";
import { Button, Card, ErrorBox, Field, Muted, Row, Screen, Segmented, T, Title } from "@/components/ui";
import { errorMessage, login, ping, register } from "@/lib/api";
import { getServer, setServer } from "@/lib/config";
import { getSession, homeForRole } from "@/lib/session";
import { useTheme } from "@/lib/theme";

const DEMO = [
  { email: "vatandas1@kentgoz.test", label: "Vatandaş", emoji: "📣" },
  { email: "operator@kentgoz.test", label: "Merkez operatörü", emoji: "🗺️" },
  { email: "saha6.1@kentgoz.test", label: "Saha ekibi", emoji: "🦺" },
  { email: "analist@kentgoz.test", label: "Analist", emoji: "📊" },
];
const DEMO_PASSWORD = "KentGoz!2026";

export default function Login() {
  const { c } = useTheme();
  const [server, setServerInput] = useState(getServer());
  const [status, setStatus] = useState<"idle" | "checking" | "ok" | "fail">("idle");
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = async () => {
    setStatus("checking");
    await setServer(server);
    setServerInput(getServer());
    setStatus((await ping()) ? "ok" : "fail");
  };

  const submit = async (e = email, p = password) => {
    setBusy(true);
    setError(null);
    try {
      await setServer(server);
      if (mode === "register") await register({ fullName, email: e.trim(), password: p });
      else await login(e.trim(), p);
      const s = getSession();
      if (s) router.replace(homeForRole(s.user.role));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen>
        <View style={{ alignItems: "center", gap: 6, marginTop: 12 }}>
          <View style={{ width: 64, height: 64, borderRadius: 18, backgroundColor: c.accent, alignItems: "center", justifyContent: "center" }}>
            <T size={30}>📍</T>
          </View>
          <Title sub="Akıllı kent sorun bildirim ve yönetim · Erzurum">KentGöz</Title>
        </View>

        <Card>
          <T weight="700">Sunucu</T>
          <Muted>Bilgisayarınızda çalışan KentGöz API adresi. Telefon ile bilgisayar aynı Wi-Fi ağında olmalı.</Muted>
          <Field label="Adres" value={server} onChangeText={(v) => { setServerInput(v); setStatus("idle"); }} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="http://192.168.1.42:8000" />
          <Row>
            <Button title="Bağlantıyı dene" variant="secondary" onPress={() => void check()} loading={status === "checking"} style={{ flex: 1 }} />
            {status === "ok" ? <T color={c.resolved} weight="700">✓ Bağlandı</T> : null}
            {status === "fail" ? <T color={c.critical} weight="700">✕ Ulaşılamadı</T> : null}
          </Row>
        </Card>

        <Card>
          <T weight="700">Demo hesaplar</T>
          <Muted>Tek dokunuşla giriş (şifre: {DEMO_PASSWORD})</Muted>
          <View style={{ gap: 8 }}>
            {DEMO.map((d) => (
              <Pressable
                key={d.email}
                onPress={() => { setMode("login"); void submit(d.email, DEMO_PASSWORD); }}
                style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: pressed ? c.surface3 : c.surface2 })}
              >
                <T size={20}>{d.emoji}</T>
                <View style={{ flex: 1 }}>
                  <T weight="600">{d.label}</T>
                  <Muted>{d.email}</Muted>
                </View>
              </Pressable>
            ))}
          </View>
        </Card>

        <Card>
          <Segmented value={mode} onChange={setMode} options={[{ value: "login", label: "Giriş yap" }, { value: "register", label: "Vatandaş kaydı" }]} />
          {mode === "register" ? <Field label="Ad soyad" value={fullName} onChangeText={setFullName} autoComplete="name" /> : null}
          <Field label="E-posta" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
          <Field label="Şifre" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" />
          {mode === "register" ? <Muted>Şifre en az 10 karakter, harf ve rakam içermeli. Kayıtla KVKK aydınlatma metnini onaylamış olursunuz.</Muted> : null}
          <Button title={mode === "login" ? "Giriş yap" : "Kayıt ol"} onPress={() => void submit()} loading={busy} disabled={!email || !password} />
        </Card>
        {error ? <ErrorBox message={error} /> : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}
