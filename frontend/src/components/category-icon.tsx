import { CloudSnow, Construction, Droplets, Lightbulb, MapPin, Trash2, Trees, type LucideIcon } from "lucide-react";
import type { CategoryGroup } from "@/lib/types";

export const GROUP_ICON: Record<CategoryGroup, LucideIcon> = {
  ROAD: Construction,
  WASTE: Trash2,
  INFRASTRUCTURE: Droplets,
  LIGHTING: Lightbulb,
  PARKS: Trees,
  WEATHER: CloudSnow,
  OTHER: MapPin,
};

export function CategoryIcon({ group, className }: { group: CategoryGroup; className?: string }) {
  const Icon = GROUP_ICON[group];
  return <Icon className={className} aria-hidden />;
}
