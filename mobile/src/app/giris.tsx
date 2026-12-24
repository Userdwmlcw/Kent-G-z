import { router } from "expo-router";
import { CircleCheck, CircleX, LogIn, MonitorSmartphone, Server, ShieldCheck, UserPlus } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, Text, View } from "react-native";
import { FIELD_ICON, IconBox, ROLE_ICON } from "@/components/icons";
import { Button, Card, ErrorBox, Field, ListItem, Muted, Row, Screen, SectionLabel, Segmented, T } from "@/components/ui";
import { errorMessage, login, ping, register } from "@/lib/api";
import { getMode, getServer, setMode, setServer, type Mode } from "@/lib/config";
import { DEMO_PASSWORD, FIELD_ACCOUNTS } from "@/lib/demo-accounts";
import { getSession, homeForRole } from "@/lib/session";
import { R, useTheme } from "@/lib/theme";

const ROLES = [
  { email: "vatandas1@kentgoz.test", label: "Vatandaş", desc: "Sorun bildirme ve takip", icon: ROLE_ICON.citizen },
  { email: "operator@kentgoz.test", label: "Merkez operatörü", desc: "İş yönetimi, ekip atama, atık ve drone", icon: ROLE_ICON.operator },
  { email: "analist@kentgoz.test", label: "Analist", desc: "Salt okunur izleme", icon: ROLE_ICON.analyst },
];
const UNITS = [...new Set(FIELD_ACCOUNTS.map((f) => f.unit))];
const VERSION = "2.4.0";

export default function Login() {
  const { c } = useTheme();
  const [mode, setModeState] = useState<Mode>(getMode());
  const [server, setServerInput] = useState(getServer());
  const [status, setStatus] = useState<"idle" | "checking" | "ok" | "fail">("idle");
  const [form, setForm] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const check = async () => {
    setStatus("checking");
    await setServer(server);
    setServerInput(getServer());
    setStatus((await ping()) ? "ok" : "fail");
  };

  const submit = async (e = email, p = password, asRegister = form === "register") => {
    setBusy(e);
    setError(null);
    try {
      await setMode(mode);
      if (mode === "server") await setServer(server);
      if (asRegister) await register({ fullName, email: e.trim(), password: p });
      else await login(e.trim(), p);
      const s = getSession();
      if (s) router.replace(homeForRole(s.user.role));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const quick = (address: string) => void submit(address, DEMO_PASSWORD, false);
  const spinner = (address: string) => (busy === address ? <ActivityIndicator color={c.accent} /> : undefined);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen>
        {/* Marka başlığı */}
        <View style={{ backgroundColor: c.brand, borderRadius: R.lg, padding: 20, gap: 14, overflow: "hidden" }}>
          <Row gap={14} style={{ flexWrap: "nowrap" }}>
            <Image source={require("../../assets/icon.png")} style={{ width: 56, height: 56, borderRadius: 14 }} accessibilityIgnoresInvertColors />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: c.brandFg, fontSize: 26, fontWeight: "700", letterSpacing: -0.5 }}>KentGöz</Text>
              <Text style={{ color: "#C9D6F0", fontSize: 13 }}>Akıllı Kent Sorun Bildirim ve Saha Yönetim Platformu</Text>
            </View>
          </Row>
          <View style={{ height: 1, backgroundColor: "#ffffff22" }} />
          <Row gap={6}>
            <ShieldCheck size={14} color="#9FB6E3" />
            <Text style={{ color: "#9FB6E3", fontSize: 12 }}>Erzurum pilot uygulaması · Sürüm {VERSION}</Text>
          </Row>
        </View>

        <Card>
          <SectionLabel>Çalışma modu</SectionLabel>
          <Segmented
            value={mode}
            onChange={(m) => { setModeState(m); void setMode(m); setError(null); }}
            options={[{ value: "demo", label: "Çevrimdışı demo", icon: MonitorSmartphone }, { value: "server", label: "Sunucuya bağlan", icon: Server }]}
          />
          {mode === "demo" ? (
            <Muted>Kurulum gerekmez: uygulama Erzurum pilot verisiyle cihaz üzerinde çalışır. Harita altlığı için internet bağlantısı gerekir.</Muted>
          ) : (
            <>
              <Muted>KentGöz API sunucusunun adresi. Telefon ile sunucu aynı ağda olmalıdır.</Muted>
              <Field label="Sunucu adresi" value={server} onChangeText={(v) => { setServerInput(v); setStatus("idle"); }} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="http://192.168.1.42:8000" />
              <Row>
                <Button title="Bağlantıyı test et" variant="secondary" onPress={() => void check()} loading={status === "checking"} style={{ flex: 1 }} />
                {status === "ok" ? <Row gap={4}><CircleCheck size={18} color={c.resolved} /><T color={c.resolved} weight="600">Bağlandı</T></Row> : null}
                {status === "fail" ? <Row gap={4}><CircleX size={18} color={c.critical} /><T color={c.critical} weight="600">Ulaşılamadı</T></Row> : null}
              </Row>
            </>
          )}
        </Card>

        <Card>
          <SectionLabel>Hesabınızla devam edin</SectionLabel>
          <Segmented
            value={form}
            onChange={(f) => { setForm(f); setError(null); }}
            options={[{ value: "login", label: "Giriş yap", icon: LogIn }, { value: "register", label: "Vatandaş kaydı", icon: UserPlus }]}
          />
          {form === "register" ? <Field label="Ad soyad" value={fullName} onChangeText={setFullName} autoComplete="name" /> : null}
          <Field label="E-posta" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" placeholder="ornek@eposta.com" />
          <Field label="Şifre" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" placeholder="••••••••••" />
          {form === "register" ? <Muted>Şifre en az 10 karakter olmalı, harf ve rakam içermelidir. Kayıt olarak KVKK aydınlatma metnini kabul etmiş olursunuz.</Muted> : null}
          <Button
            title={form === "login" ? "Giriş yap" : "Hesap oluştur"}
            icon={form === "login" ? LogIn : UserPlus}
            onPress={() => void submit()}
            loading={busy === email && !!email}
            disabled={!email || !password}
          />
          {error ? <ErrorBox message={error} /> : null}
        </Card>

        <Card>
          <SectionLabel>Hızlı demo girişi</SectionLabel>
          <Muted>Tek dokunuşla rol seçin. Demo şifresi: {DEMO_PASSWORD}</Muted>
          <View style={{ gap: 8 }}>
            {ROLES.map((r) => (
              <ListItem key={r.email} title={r.label} subtitle={r.desc} left={<IconBox icon={r.icon} />} right={spinner(r.email)} onPress={() => quick(r.email)} />
            ))}
          </View>
        </Card>

        <Card>
          <SectionLabel>Saha ekipleri</SectionLabel>
          <Muted>Her iş, sorumlu birimin saha ekibine yönlendirilir: su arızası ESKİ’ye, yol çukuru Fen İşleri’ne, atık Temizlik İşleri’ne düşer.</Muted>
          {UNITS.map((unit) => (
            <View key={unit} style={{ gap: 6, marginTop: 4 }}>
              <T size={12} weight="600" color={c.fg2}>{unit}</T>
              {FIELD_ACCOUNTS.filter((f) => f.unit === unit).map((f) => (
                <ListItem key={f.email} title={f.team} subtitle={f.email} left={<IconBox icon={FIELD_ICON[f.kind]} size={34} color={c.brand2} />} right={spinner(f.email)} onPress={() => quick(f.email)} />
              ))}
            </View>
          ))}
        </Card>

        <Text style={{ textAlign: "center", color: c.muted, fontSize: 11, marginTop: 4 }}>KentGöz · Mobil Programlama Dersi Projesi · Atatürk Üniversitesi</Text>
      </Screen>
    </KeyboardAvoidingView>
  );
}
