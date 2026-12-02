import L from "leaflet";
import { MarkerClusterGroup } from "leaflet.markercluster";
import { useEffect, useMemo, useRef } from "react";
import { useMap } from "react-leaflet";
import { URGENCY } from "@/lib/issue-style";
import type { IssueListItem, IssueUrgency } from "@/lib/types";
import { htmlIcon } from "./base-map";
import { IssuePin } from "./issue-pin";

type UrgentMarker = L.Marker & { kgUrgency?: IssueUrgency; kgId?: string };

/**
 * Kümelenmiş sorun işaretçileri. Küme rengi kümedeki EN ACİL işe göre belirlenir: içinde kritik iş
 * olan küme kırmızı görünür; uzaklaştırılmış haritada bile acil bölgeler gözden kaçmaz.
 */
export function ClusterLayer({ issues, selectedId, onSelect }: { issues: IssueListItem[]; selectedId: string | null; onSelect: (id: string) => void }) {
  const map = useMap();
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  const group = useMemo(
    () =>
      new MarkerClusterGroup({
        showCoverageOnHover: false,
        spiderfyOnMaxZoom: true,
        maxClusterRadius: 50,
        disableClusteringAtZoom: 17,
        iconCreateFunction: (cluster) => {
          let worst: IssueUrgency = "RESOLVED";
          for (const m of cluster.getAllChildMarkers() as UrgentMarker[]) {
            const u = m.kgUrgency;
            if (u && URGENCY[u].rank < URGENCY[worst].rank) worst = u;
          }
          const count = cluster.getChildCount();
          const color = URGENCY[worst].color;
          const size = Math.round(Math.min(56, 30 + Math.log2(count) * 6));
          return L.divIcon({
            className: "kg-marker",
            iconSize: [size, size],
            html: `<div class="kg-cluster" style="width:${size}px;height:${size}px;background:${color};box-shadow:0 0 0 6px ${color}33,0 3px 10px rgba(0,0,0,.3);font-size:${size > 40 ? 14 : 12}px" aria-label="${count} kayıt — en yüksek aciliyet: ${URGENCY[worst].label}">${count}</div>`,
          });
        },
      }),
    [],
  );

  useEffect(() => {
    // Eklenti Leaflet 2 tipleriyle gelir; çalışma zamanında Leaflet 1.9 katmanıdır
    const layer = group as unknown as L.Layer;
    map.addLayer(layer);
    return () => {
      map.removeLayer(layer);
    };
  }, [map, group]);

  useEffect(() => {
    group.clearLayers();
    const markers = issues.map((issue) => {
      const selected = issue.id === selectedId;
      const m = L.marker([issue.latitude, issue.longitude], {
        icon: htmlIcon(<IssuePin lifecycle={issue.lifecycle} urgency={issue.urgency} group={issue.category.group} selected={selected} />),
        title: `${issue.trackingCode} · ${issue.title}`,
        zIndexOffset: selected ? 2000 : 100 - URGENCY[issue.urgency].rank * 10,
        keyboard: true,
      }) as UrgentMarker;
      m.kgUrgency = issue.urgency;
      m.kgId = issue.id;
      m.on("click", (e) => {
        L.DomEvent.stopPropagation(e);
        onSelectRef.current(issue.id);
      });
      return m;
    });
    group.addLayers(markers);
  }, [group, issues, selectedId]);

  return null;
}
