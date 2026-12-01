"use client";

import { MarkerClusterer, type Renderer } from "@googlemaps/markerclusterer";
import { AdvancedMarker, useMap } from "@vis.gl/react-google-maps";
import { useCallback, useEffect, useMemo, useState } from "react";
import { URGENCY } from "@/lib/issue-style";
import type { IssueListItem, IssueUrgency } from "@/lib/types";
import { IssuePin } from "./issue-pin";

type MarkerEl = google.maps.marker.AdvancedMarkerElement;

/**
 * Küme rengi kümedeki EN ACİL işe göre belirlenir: içinde kritik iş olan küme kırmızı görünür.
 * Böylece uzaklaştırılmış haritada bile acil bölgeler gözden kaçmaz.
 */
function makeRenderer(urgencyOf: WeakMap<object, IssueUrgency>): Renderer {
  return {
    render: ({ count, position, markers }) => {
      let worst: IssueUrgency = "RESOLVED";
      for (const m of markers ?? []) {
        const u = urgencyOf.get(m);
        if (u && URGENCY[u].rank < URGENCY[worst].rank) worst = u;
      }
      const color = URGENCY[worst].color;
      const size = Math.min(56, 30 + Math.log2(count) * 6);
      const el = document.createElement("div");
      el.style.cssText = `width:${size}px;height:${size}px;border-radius:9999px;display:flex;align-items:center;justify-content:center;
        background:${color};color:#fff;font:700 ${size > 40 ? 14 : 12}px/1 Inter,system-ui,sans-serif;
        border:3px solid rgba(255,255,255,.9);box-shadow:0 0 0 6px ${color}33,0 3px 10px rgba(0,0,0,.3);`;
      el.textContent = String(count);
      el.setAttribute("aria-label", `${count} kayıt — en yüksek aciliyet: ${URGENCY[worst].label}`);
      return new google.maps.marker.AdvancedMarkerElement({ position, content: el, zIndex: 1000 + count });
    },
  };
}

export function ClusteredIssues({
  issues,
  selectedId,
  onSelect,
}: {
  issues: IssueListItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const map = useMap();
  const [markers, setMarkers] = useState<Record<string, MarkerEl>>({});
  const [urgencyOf] = useState(() => new WeakMap<object, IssueUrgency>());

  const clusterer = useMemo(() => {
    if (!map) return null;
    return new MarkerClusterer({ map, renderer: makeRenderer(urgencyOf) });
  }, [map, urgencyOf]);

  // Bağla / ayır simetrik olmalı (React StrictMode effect'leri geliştirmede iki kez çalıştırır)
  useEffect(() => {
    if (!clusterer || !map) return;
    clusterer.setMap(map);
    return () => clusterer.setMap(null);
  }, [clusterer, map]);

  const urgencyById = useMemo(() => new Map(issues.map((i) => [i.id, i.urgency])), [issues]);

  // İşaretçileri kümeleyiciye ver; önce aciliyetleri eşle ki küme renkleri doğru çıksın
  useEffect(() => {
    if (!clusterer) return;
    for (const [id, marker] of Object.entries(markers)) {
      const urgency = urgencyById.get(id);
      if (urgency) urgencyOf.set(marker, urgency);
    }
    clusterer.clearMarkers();
    clusterer.addMarkers(Object.values(markers));
  }, [clusterer, markers, urgencyById, urgencyOf]);

  // Kararlı ref fonksiyonu: her render'da işaretçiler kaldırılıp eklenmesin
  const setMarkerRef = useCallback((marker: MarkerEl | null, id: string) => {
    setMarkers((prev) => {
      if ((marker && prev[id] === marker) || (!marker && !prev[id])) return prev;
      const next = { ...prev };
      if (marker) next[id] = marker;
      else delete next[id];
      return next;
    });
  }, []);

  return (
    <>
      {issues.map((issue) => (
        <IssueMarker key={issue.id} issue={issue} selected={issue.id === selectedId} onSelect={onSelect} setMarkerRef={setMarkerRef} />
      ))}
    </>
  );
}

function IssueMarker({
  issue,
  selected,
  onSelect,
  setMarkerRef,
}: {
  issue: IssueListItem;
  selected: boolean;
  onSelect: (id: string) => void;
  setMarkerRef: (marker: MarkerEl | null, id: string) => void;
}) {
  const id = issue.id;
  const ref = useCallback((marker: MarkerEl | null) => setMarkerRef(marker, id), [setMarkerRef, id]);
  return (
    <AdvancedMarker
      position={{ lat: issue.latitude, lng: issue.longitude }}
      ref={ref}
      onClick={() => onSelect(id)}
      title={`${issue.trackingCode} · ${issue.title}`}
      zIndex={selected ? 2000 : 100 - URGENCY[issue.urgency].rank * 10}
    >
      <IssuePin lifecycle={issue.lifecycle} urgency={issue.urgency} group={issue.category.group} selected={selected} />
    </AdvancedMarker>
  );
}
