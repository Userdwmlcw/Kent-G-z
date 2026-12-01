import type { CategoryGroup, IssueLifecycle, IssueListItem, IssueUrgency } from "@/lib/types";

export interface FeedFilters {
  urgencies: IssueUrgency[];
  lifecycles: IssueLifecycle[];
  groups: CategoryGroup[];
  query: string;
  onlySlaBreached: boolean;
  /** Kış operasyonu: kar birikimi, buzlanma, çatı/saçak buzu */
  winterOnly: boolean;
  /** Yalnızca kamera / merkez gözlemiyle açılanlar */
  staffOnly: boolean;
}

export const DEFAULT_FILTERS: FeedFilters = {
  urgencies: [],
  lifecycles: [],
  groups: [],
  query: "",
  onlySlaBreached: false,
  winterOnly: false,
  staffOnly: false,
};

function normalize(text: string): string {
  return text.toLocaleLowerCase("tr-TR");
}

/** Boş dizi = filtre yok */
export function applyFilters(items: IssueListItem[], f: FeedFilters): IssueListItem[] {
  const q = normalize(f.query.trim());
  return items.filter(
    (i) =>
      (f.urgencies.length === 0 || f.urgencies.includes(i.urgency)) &&
      (f.lifecycles.length === 0 || f.lifecycles.includes(i.lifecycle)) &&
      (f.groups.length === 0 || f.groups.includes(i.category.group)) &&
      (!f.onlySlaBreached || (i.slaBreached && i.urgency !== "RESOLVED")) &&
      (!f.winterOnly || i.category.winterOps) &&
      (!f.staffOnly || i.originChannel === "CAMERA" || i.originChannel === "STAFF_OBSERVATION") &&
      (q === "" ||
        normalize(i.trackingCode).includes(q) ||
        normalize(i.title).includes(q) ||
        normalize(i.neighbourhood ?? "").includes(q)),
  );
}

export function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

export function activeFilterCount(f: FeedFilters): number {
  return f.urgencies.length + f.lifecycles.length + f.groups.length + (f.query ? 1 : 0) + (f.onlySlaBreached ? 1 : 0) + (f.winterOnly ? 1 : 0) + (f.staffOnly ? 1 : 0);
}
