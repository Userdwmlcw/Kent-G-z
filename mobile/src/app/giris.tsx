import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, View } from "react-native";
import { Button, Card, ErrorBox, Field, Muted, Row, Screen, Segmented, T, Title } from "@/components/ui";
import { errorMessage, login, ping, register } from "@/lib/api";
import { DEMO_PASSWORD, FIELD_ACCOUNTS } from "@/lib/demo-accounts";
import { getMode, getServer, setMode, setServer, type Mode } from "@/lib/config";
import { getSession, homeForRole } from "@/lib/session";
import { useTheme } from "@/lib/theme";

const DEMO = [
  { email: "vatandas1@kentgoz.test", label: "Vatandaş", emoji: "📣" },
  { email: "operator@kentgoz.test", label: "Merkez operatörü", emoji: "🗺️" },
  { email: "analist@kentgoz.test", label: "Analist", emoji: "📊" },
];

const UNITS = [...new Set(FIELD_ACCOUNTS.map((f) => f.unit))];

export default function Login() {
  const { c } = useTheme();
  const [mode, setModeState] = useState<Mode>(getMode());
  const [server, setServerInput] = useState(getServer());
  const [status, setStatus] = useState<"idle" | "checking" | "ok" | "fail">("idle");
  const [form, setForm] = useState<"login" | "register">("login");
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
      await setMode(mode);
      if (mode === "server") await setServer(server);
      if (form === "register") await register({ fullName, email: e.trim(), password: p });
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
          <T weight="700">Çalışma modu</T>
          <Segmented
            value={mode}
            onChange={(m) => { setModeState(m); void setMode(m); setError(null); }}
            options={[{ value: "demo", label: "📱 Çevrimdışı demo" }, { value: "server", label: "🖥️ Sunucuya bağlan" }]}
          />
          {mode === "demo" ? (
            <Muted>Kurulum gerekmez. Uygulama Erzurum pilot verisiyle telefonun içinde çalışır: bildirim, kümeleme, akıllı değerlendirme, ekip önerisi, saha kapatma, atık sensörleri ve drone onayı. Harita için internet gerekir.</Muted>
          ) : (
            <Muted>Bilgisayarınızda çalışan KentGöz API adresi. Telefon ile bilgisayar aynı Wi-Fi ağında olmalı.</Muted>
          )}
        </Card>

        {mode === "server" ? (
        <Card>
          <Field label="Adres" value={server} onChangeText={(v) => { setServerInput(v); setStatus("idle"); }} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="http://192.168.1.42:8000" />
          <Row>
            <Button title="Bağlantıyı dene" variant="secondary" onPress={() => void check()} loading={status === "checking"} style={{ flex: 1 }} />
            {status === "ok" ? <T color={c.resolved} weight="700">✓ Bağlandı</T> : null}
            {status === "fail" ? <T color={c.critical} weight="700">✕ Ulaşılamadı</T> : null}
          </Row>
        </Card>
        ) : null}

        <Card>
          <T weight="700">Demo hesaplar</T>
          <Muted>Tek dokunuşla giriş (şifre: {DEMO_PASSWORD})</Muted>
          <View style={{ gap: 8 }}>
            {DEMO.map((d) => (
              <Pressable
                key={d.email}
                onPress={() => { setForm("login"); void submit(d.email, DEMO_PASSWORD); }}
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
          <T weight="700">🦺 Saha ekipleri</T>
          <Muted>Her birimin kendi saha ekranı vardır: su arızasını ESKİ, çukuru Fen İşleri, çöpü Temizlik ekibi görür. Birimi seçip girin.</Muted>
          {UNITS.map((unit) => (
            <View key={unit} style={{ gap: 6 }}>
              <T size={12} weight="700" color={c.muted}>{unit.toLocaleUpperCase("tr-TR")}</T>
              {FIELD_ACCOUNTS.filter((f) => f.unit === unit).map((f) => (
                <Pressable
                  key={f.email}
                  onPress={() => { setForm("login"); void submit(f.email, DEMO_PASSWORD); }}
                  style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: c.border, backgroundColor: pressed ? c.surface3 : c.surface2 })}
                >
                  <T size={18}>{f.emoji}</T>
                  <View style={{ flex: 1 }}>
                    <T weight="600">{f.team}</T>
                    <Muted>{f.email}</Muted>
                  </View>
                </Pressable>
              ))}
            </View>
          ))}
        </Card>

        <Card>
          <Segmented value={form} onChange={setForm} options={[{ value: "login", label: "Giriş yap" }, { value: "register", label: "Vatandaş kaydı" }]} />
          {form === "register" ? <Field label="Ad soyad" value={fullName} onChangeText={setFullName} autoComplete="name" /> : null}
          <Field label="E-posta" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
          <Field label="Şifre" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" />
          {form === "register" ? <Muted>Şifre en az 10 karakter, harf ve rakam içermeli. Kayıtla KVKK aydınlatma metnini onaylamış olursunuz.</Muted> : null}
          <Button title={form === "login" ? "Giriş yap" : "Kayıt ol"} onPress={() => void submit()} loading={busy} disabled={!email || !password} />
        </Card>
        {error ? <ErrorBox message={error} /> : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}
