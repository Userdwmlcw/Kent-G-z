import { Check, ChevronRight, Inbox, type LucideIcon } from "lucide-react-native";
import { type ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { R, useTheme } from "@/lib/theme";

/** İçerik genişliği sınırı: yatay ekranda ve tablette satırlar okunur uzunlukta kalır */
export const CONTENT_MAX_WIDTH = 760;

export function Screen({ children, scroll = true, padded = true, onRefresh }: { children: ReactNode; scroll?: boolean; padded?: boolean; onRefresh?: ReactNode }) {
  const { c } = useTheme();
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const body: StyleProp<ViewStyle> = [
    { width: "100%", maxWidth: CONTENT_MAX_WIDTH, alignSelf: "center" },
    padded ? { paddingHorizontal: landscape ? 24 : 16, paddingTop: 16, gap: 12 } : null,
  ];
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: c.bg }}>
      {scroll ? (
        <ScrollView contentContainerStyle={[body, { paddingBottom: 40 }]} keyboardShouldPersistTaps="handled" refreshControl={onRefresh as never}>
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1 }, body]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

/** Ekran başlığı: üstte küçük bölüm etiketi, büyük başlık, açıklama */
export function Title({ children, sub, eyebrow }: { children: ReactNode; sub?: ReactNode; eyebrow?: string }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: 3, marginBottom: 2 }}>
      {eyebrow ? <Text style={[styles.eyebrow, { color: c.accent }]}>{eyebrow.toLocaleUpperCase("tr-TR")}</Text> : null}
      <Text style={{ fontSize: 24, fontWeight: "700", color: c.fg, letterSpacing: -0.4 }}>{children}</Text>
      {sub ? <Text style={{ fontSize: 13, lineHeight: 18, color: c.muted }}>{sub}</Text> : null}
    </View>
  );
}

/** Numaralı adım başlığı; tamamlanınca onay ikonu ve yeşil renk */
export function Step({ n, title, done = false }: { n: number; title: string; done?: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: done ? c.resolved : c.accentSoft }}>
        {done ? <Check size={15} color="#fff" strokeWidth={3} /> : <Text style={{ fontSize: 13, fontWeight: "700", color: c.accent }}>{n}</Text>}
      </View>
      <Text style={{ fontSize: 15, fontWeight: "700", color: c.fg }}>{title}</Text>
    </View>
  );
}

/** Kart içi veya liste üstü küçük, büyük harfli bölüm etiketi */
export function SectionLabel({ children, right }: { children: string; right?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 4 }}>
      <Text style={[styles.eyebrow, { color: c.muted }]}>{children.toLocaleUpperCase("tr-TR")}</Text>
      {right}
    </View>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const { c, dark } = useTheme();
  const base = [styles.card, { backgroundColor: c.surface, borderColor: c.border }, !dark && styles.shadow, style];
  if (!onPress) return <View style={base}>{children}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [...base, pressed && { backgroundColor: c.surface2 }]} accessibilityRole="button">
      {children}
    </Pressable>
  );
}

export function T({ children, size = 14, weight = "400", color, style, numberOfLines }: {
  children: ReactNode; size?: number; weight?: "400" | "500" | "600" | "700" | "800"; color?: string; style?: StyleProp<object>; numberOfLines?: number;
}) {
  const { c } = useTheme();
  return (
    <Text numberOfLines={numberOfLines} style={[{ fontSize: size, fontWeight: weight, color: color ?? c.fg }, style]}>
      {children}
    </Text>
  );
}

export function Muted({ children, size = 12, numberOfLines }: { children: ReactNode; size?: number; numberOfLines?: number }) {
  const { c } = useTheme();
  return (
    <Text numberOfLines={numberOfLines} style={{ fontSize: size, lineHeight: Math.round(size * 1.45), color: c.muted }}>
      {children}
    </Text>
  );
}

type Variant = "primary" | "secondary" | "success" | "danger" | "ghost";
export function Button({ title, onPress, variant = "primary", loading = false, disabled = false, icon: Icon, style }: {
  title: string; onPress: () => void; variant?: Variant; loading?: boolean; disabled?: boolean; icon?: LucideIcon; style?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  const bg = { primary: c.accent, secondary: c.surface, success: c.resolved, danger: c.critical, ghost: "transparent" }[variant];
  const fg = variant === "secondary" ? c.fg : variant === "ghost" ? c.accent : "#fff";
  const border = variant === "secondary" ? c.border : variant === "ghost" ? "transparent" : bg;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      style={({ pressed }) => [styles.button, { backgroundColor: bg, borderColor: border, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 }, style]}
    >
      {loading ? <ActivityIndicator color={fg} /> : Icon ? <Icon size={18} color={fg} strokeWidth={2.2} /> : null}
      <Text style={{ color: fg, fontWeight: "600", fontSize: 15, letterSpacing: 0.1 }}>{title}</Text>
    </Pressable>
  );
}

export function Pill({ label, color, solid = false, icon: Icon }: { label: string; color: string; solid?: boolean; icon?: LucideIcon }) {
  return (
    <View style={[styles.pill, { backgroundColor: solid ? color : `${color}14`, borderColor: solid ? color : `${color}40` }]}>
      {Icon ? <Icon size={12} color={solid ? "#fff" : color} strokeWidth={2.4} /> : null}
      <Text style={{ fontSize: 11, fontWeight: "600", color: solid ? "#fff" : color }}>{label}</Text>
    </View>
  );
}

export function Field(props: TextInputProps & { label: string }) {
  const { c } = useTheme();
  const { label, style, ...rest } = props;
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 13, fontWeight: "600", color: c.fg2 }}>{label}</Text>
      <TextInput placeholderTextColor={c.muted} style={[styles.input, { backgroundColor: c.surface2, borderColor: c.border, color: c.fg }, style]} {...rest} />
    </View>
  );
}

export function Segmented<V extends string>({ value, options, onChange }: { value: V; options: { value: V; label: string; icon?: LucideIcon }[]; onChange: (v: V) => void }) {
  const { c, dark } = useTheme();
  return (
    <View style={[styles.segment, { backgroundColor: c.surface3 }]}>
      {options.map((o) => {
        const on = o.value === value;
        const Icon = o.icon;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={[styles.segmentItem, on && { backgroundColor: c.surface }, on && !dark && styles.shadow]}
          >
            {Icon ? <Icon size={15} color={on ? c.accent : c.muted} strokeWidth={2.2} /> : null}
            <Text style={{ fontSize: 13, fontWeight: on ? "700" : "500", color: on ? c.fg : c.muted }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Dokunulabilir liste satırı: ikon kutusu, başlık, alt metin, sağda ok */
export function ListItem({ title, subtitle, left, right, onPress }: { title: string; subtitle?: string; left?: ReactNode; right?: ReactNode; onPress?: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.listItem, { borderColor: c.border, backgroundColor: pressed ? c.surface3 : c.surface2 }]}
    >
      {left}
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={{ fontSize: 14, fontWeight: "600", color: c.fg }} numberOfLines={1}>{title}</Text>
        {subtitle ? <Text style={{ fontSize: 12, color: c.muted }} numberOfLines={1}>{subtitle}</Text> : null}
      </View>
      {right ?? <ChevronRight size={18} color={c.muted} />}
    </Pressable>
  );
}

export function Loading({ label = "Yükleniyor…" }: { label?: string }) {
  const { c } = useTheme();
  return (
    <View style={styles.center}>
      <ActivityIndicator color={c.accent} />
      <Muted>{label}</Muted>
    </View>
  );
}

export function Empty({ title, text, icon: Icon = Inbox }: { title: string; text?: string; icon?: LucideIcon }) {
  const { c } = useTheme();
  return (
    <View style={styles.center}>
      <View style={{ width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center", backgroundColor: c.surface3 }}>
        <Icon size={26} color={c.muted} strokeWidth={1.8} />
      </View>
      <T weight="700">{title}</T>
      {text ? <Text style={{ fontSize: 13, color: c.muted, textAlign: "center", maxWidth: 320 }}>{text}</Text> : null}
    </View>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { c } = useTheme();
  return (
    <View style={[styles.card, { borderColor: `${c.critical}55`, backgroundColor: `${c.critical}0D`, gap: 8, borderLeftWidth: 4, borderLeftColor: c.critical }]}>
      <T weight="700" color={c.critical}>Bir sorun oluştu</T>
      <Muted size={13}>{message}</Muted>
      {onRetry ? <Button title="Tekrar dene" variant="secondary" onPress={onRetry} /> : null}
    </View>
  );
}

export function Row({ children, gap = 8, style }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: "row", alignItems: "center", gap, flexWrap: "wrap" }, style]}>{children}</View>;
}

export function Stat({ label, value, color }: { label: string; value: string | number; color?: string }) {
  const { c, dark } = useTheme();
  return (
    <View style={[styles.card, { flex: 1, minWidth: 100, backgroundColor: c.surface, borderColor: c.border, gap: 4, borderTopWidth: 3, borderTopColor: color ?? c.accent }, !dark && styles.shadow]}>
      <Text style={[styles.eyebrow, { color: c.muted, fontSize: 10 }]}>{label.toLocaleUpperCase("tr-TR")}</Text>
      <T size={24} weight="700" color={color ?? c.fg}>{value}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: R.lg, padding: 14, gap: 8 },
  shadow: { shadowColor: "#0B2A5B", shadowOpacity: 0.06, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  button: { flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", borderRadius: R.md, borderWidth: 1, minHeight: 48, paddingHorizontal: 16 },
  pill: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: R.sm, paddingHorizontal: 7, paddingVertical: 3, borderWidth: 1, alignSelf: "flex-start" },
  input: { borderWidth: 1, borderRadius: R.md, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  segment: { flexDirection: "row", borderRadius: R.md, padding: 3, gap: 3 },
  segmentItem: { flex: 1, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", paddingVertical: 9, borderRadius: 8 },
  listItem: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, paddingHorizontal: 12, borderRadius: R.md, borderWidth: 1 },
  eyebrow: { fontSize: 11, fontWeight: "700", letterSpacing: 0.8 },
  center: { alignItems: "center", justifyContent: "center", gap: 10, padding: 32 },
});
