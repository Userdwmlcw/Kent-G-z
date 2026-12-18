import { type ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTheme } from "@/lib/theme";

export function Screen({ children, scroll = true, padded = true, onRefresh }: { children: ReactNode; scroll?: boolean; padded?: boolean; onRefresh?: ReactNode }) {
  const { c } = useTheme();
  const body = padded ? { padding: 16, gap: 12 } : undefined;
  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.bg }}>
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

export function Title({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: 2 }}>
      <Text style={{ fontSize: 22, fontWeight: "800", color: c.fg }}>{children}</Text>
      {sub ? <Text style={{ fontSize: 13, color: c.muted }}>{sub}</Text> : null}
    </View>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const { c } = useTheme();
  const base = [styles.card, { backgroundColor: c.surface, borderColor: c.border }, style];
  if (!onPress) return <View style={base}>{children}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [...base, pressed && { opacity: 0.75 }]} accessibilityRole="button">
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
    <Text numberOfLines={numberOfLines} style={{ fontSize: size, color: c.muted }}>
      {children}
    </Text>
  );
}

type Variant = "primary" | "secondary" | "success" | "danger";
export function Button({ title, onPress, variant = "primary", loading = false, disabled = false, icon, style }: {
  title: string; onPress: () => void; variant?: Variant; loading?: boolean; disabled?: boolean; icon?: ReactNode; style?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  const bg = { primary: c.accent, secondary: c.surface, success: c.resolved, danger: c.critical }[variant];
  const fg = variant === "secondary" ? c.fg : "#fff";
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, borderColor: variant === "secondary" ? c.border : bg, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon}
      <Text style={{ color: fg, fontWeight: "700", fontSize: 15 }}>{title}</Text>
    </Pressable>
  );
}

export function Pill({ label, color, solid = false }: { label: string; color: string; solid?: boolean }) {
  return (
    <View style={[styles.pill, { backgroundColor: solid ? color : `${color}22`, borderColor: `${color}55` }]}>
      <Text style={{ fontSize: 11, fontWeight: "700", color: solid ? "#fff" : color }}>{label}</Text>
    </View>
  );
}

export function Field(props: TextInputProps & { label: string }) {
  const { c } = useTheme();
  const { label, style, ...rest } = props;
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 13, fontWeight: "600", color: c.fg2 }}>{label}</Text>
      <TextInput
        placeholderTextColor={c.muted}
        style={[styles.input, { backgroundColor: c.surface, borderColor: c.border, color: c.fg }, style]}
        {...rest}
      />
    </View>
  );
}

export function Segmented<V extends string>({ value, options, onChange }: { value: V; options: { value: V; label: string }[]; onChange: (v: V) => void }) {
  const { c } = useTheme();
  return (
    <View style={[styles.segment, { backgroundColor: c.surface3 }]}>
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => onChange(o.value)} style={[styles.segmentItem, o.value === value && { backgroundColor: c.surface }]}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: o.value === value ? c.fg : c.muted }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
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

export function Empty({ title, text, emoji = "📭" }: { title: string; text?: string; emoji?: string }) {
  return (
    <View style={styles.center}>
      <Text style={{ fontSize: 34 }}>{emoji}</Text>
      <T weight="700">{title}</T>
      {text ? <Muted>{text}</Muted> : null}
    </View>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { c } = useTheme();
  return (
    <View style={[styles.card, { borderColor: `${c.critical}66`, backgroundColor: `${c.critical}11`, gap: 8 }]}>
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
  const { c } = useTheme();
  return (
    <View style={[styles.card, { flex: 1, minWidth: 100, backgroundColor: c.surface, borderColor: c.border, gap: 2 }]}>
      <Muted size={11}>{label.toLocaleUpperCase("tr-TR")}</Muted>
      <T size={22} weight="800" color={color}>{value}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 6 },
  button: { flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", borderRadius: 12, borderWidth: 1, minHeight: 48, paddingHorizontal: 16 },
  pill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, borderWidth: 1, alignSelf: "flex-start" },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  segment: { flexDirection: "row", borderRadius: 12, padding: 4, gap: 4 },
  segmentItem: { flex: 1, alignItems: "center", paddingVertical: 8, borderRadius: 9 },
  center: { alignItems: "center", justifyContent: "center", gap: 8, padding: 32 },
});
