const rtf = new Intl.RelativeTimeFormat("tr", { numeric: "auto" });
const dateTime = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul" });
const timeOnly = new Intl.DateTimeFormat("tr-TR", { timeStyle: "short", timeZone: "Europe/Istanbul" });

/** "3 dakika önce", "2 saat sonra" */
export function relativeTime(iso: string, now: number = Date.now()): string {
  const diffSec = Math.round((new Date(iso).getTime() - now) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 45) return "az önce";
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.round(diffSec / 3600), "hour");
  if (abs < 86_400 * 30) return rtf.format(Math.round(diffSec / 86_400), "day");
  return rtf.format(Math.round(diffSec / (86_400 * 30)), "month");
}

export function formatDateTime(iso: string): string {
  return dateTime.format(new Date(iso));
}

export function formatTime(iso: string): string {
  return timeOnly.format(new Date(iso));
}

/** SLA'ya kalan / aşılan süre: "5 sa kaldı" · "2 gün gecikti" */
export function slaText(dueIso: string | null, now: number = Date.now()): { text: string; overdue: boolean } | null {
  if (!dueIso) return null;
  const diffMin = Math.round((new Date(dueIso).getTime() - now) / 60_000);
  const overdue = diffMin < 0;
  const abs = Math.abs(diffMin);
  const span = abs < 60 ? `${abs} dk` : abs < 48 * 60 ? `${Math.round(abs / 60)} sa` : `${Math.round(abs / 1440)} gün`;
  return { text: overdue ? `${span} gecikti` : `${span} kaldı`, overdue };
}

export function formatKm(km: number | null): string {
  if (km === null) return "—";
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} km`;
}

export function formatTry(value: number): string {
  return value.toLocaleString("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 });
}
