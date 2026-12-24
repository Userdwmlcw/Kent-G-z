import {
  BarChart3,
  Construction,
  Droplets,
  Flame,
  HardHat,
  Lightbulb,
  LayoutDashboard,
  MapPin,
  Megaphone,
  Snowflake,
  TrafficCone,
  Trash2,
  Trees,
  Truck,
  Waves,
  type LucideIcon,
} from "lucide-react-native";
import { View } from "react-native";
import { R, useTheme } from "@/lib/theme";
import type { CategoryGroup } from "@/lib/types";
import type { FieldAccount } from "@/lib/demo-accounts";

/** Kategori grubu → ikon (emoji yerine tek tip çizgi ikonlar) */
export const GROUP_ICON: Record<CategoryGroup, LucideIcon> = {
  INFRASTRUCTURE: Droplets,
  WASTE: Trash2,
  ROAD: Construction,
  LIGHTING: Lightbulb,
  PARKS: Trees,
  WEATHER: Snowflake,
  OTHER: MapPin,
};

/** Saha ekibi türü → ikon */
export const FIELD_ICON: Record<FieldAccount["kind"], LucideIcon> = {
  water: Droplets,
  sewer: Waves,
  waste: Trash2,
  truck: Truck,
  road: Construction,
  sidewalk: HardHat,
  light: Lightbulb,
  signal: TrafficCone,
  tree: Trees,
  snow: Snowflake,
  salt: Snowflake,
  fire: Flame,
};

export const ROLE_ICON = { citizen: Megaphone, operator: LayoutDashboard, analyst: BarChart3, field: HardHat } as const;

/** Renkli zemin üzerinde ikon kutusu (liste satırları, kartlar) */
export function IconBox({ icon: Icon, color, size = 40, solid = false }: { icon: LucideIcon; color?: string; size?: number; solid?: boolean }) {
  const { c } = useTheme();
  const tone = color ?? c.accent;
  return (
    <View style={{ width: size, height: size, borderRadius: R.md, alignItems: "center", justifyContent: "center", backgroundColor: solid ? tone : `${tone}1A` }}>
      <Icon size={Math.round(size * 0.5)} color={solid ? "#fff" : tone} strokeWidth={2} />
    </View>
  );
}

export function GroupGlyph({ group, color, size = 18 }: { group: CategoryGroup; color: string; size?: number }) {
  const Icon = GROUP_ICON[group];
  return <Icon size={size} color={color} strokeWidth={2} />;
}
