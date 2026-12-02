import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { API_BASE, refreshSession } from "@/lib/api";
import { useSession } from "@/lib/auth";
import { queryKeys } from "@/lib/queries";

/** Olay → yenilenecek sorgular */
const INVALIDATE: Record<string, ReadonlyArray<readonly unknown[]>> = {
  "issue.created": [queryKeys.issues, ["blind-spots"], queryKeys.teams],
  "issue.merged": [queryKeys.issues],
  "issue.status_changed": [queryKeys.issues, queryKeys.teams, ["my-tasks"], queryKeys.containers, queryKeys.wasteOverview],
  "container.updated": [queryKeys.containers, queryKeys.wasteOverview, ["container"]],
  "drone.telemetry": [queryKeys.drones],
  "drone.detection": [["detections"], queryKeys.drones],
  "drone.mission_planned": [queryKeys.missions, queryKeys.drones],
  "notification.created": [["notifications"], ["my-reports"], ["my-tasks"]],
};

/**
 * Sunucudan canlı olay akışı (Server-Sent Events). Komuta ekranı ve diğer paneller periyodik
 * sorgulamayı beklemeden güncellenir. Bağlantı koparsa tarayıcı kendisi yeniden bağlanır;
 * anahtar süresi dolduysa önce yenilenir.
 */
export function LiveEvents() {
  const qc = useQueryClient();
  const { session } = useSession();
  const token = session?.accessToken ?? null;

  useEffect(() => {
    if (!token || typeof EventSource === "undefined") return;
    const source = new EventSource(`${API_BASE}/events/stream?access_token=${encodeURIComponent(token)}`);
    let failures = 0;
    const handler = (e: MessageEvent<string>) => {
      failures = 0;
      for (const key of INVALIDATE[e.type] ?? []) void qc.invalidateQueries({ queryKey: key });
    };
    for (const name of Object.keys(INVALIDATE)) source.addEventListener(name, handler as EventListener);
    source.onerror = () => {
      failures += 1;
      // İlk hatada anahtarı yenilemeyi dene (oturum değişince bu etki yeniden kurulur)
      if (failures === 2) {
        source.close();
        void refreshSession();
      }
    };
    return () => source.close();
  }, [token, qc]);

  return null;
}
