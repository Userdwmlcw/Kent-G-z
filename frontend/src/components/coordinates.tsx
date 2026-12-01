"use client";

import { Check, Copy, ExternalLink, Navigation } from "lucide-react";
import { useState } from "react";
import { decimalText, directionsUrl, googleMapsUrl, type LatLng } from "@/lib/geo";
import { cn } from "./ui/cn";

/**
 * Koordinat aktarım kutusu: ondalık derece (kopyalanabilir), DMS, Google Haritalar'da aç ve yol tarifi.
 * Telsiz/telefonla iletim ve diğer kurumlara aktarım için.
 */
export function Coordinates({ point, dms, compact = false, className }: { point: LatLng; dms?: string; compact?: boolean; className?: string }) {
  const [copied, setCopied] = useState(false);
  const text = decimalText(point);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className={cn("rounded-lg border border-border bg-surface-2", compact ? "p-2" : "p-3", className)}>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Koordinat (WGS84)</p>
          <p className="truncate font-mono text-sm text-fg tabular">{text}</p>
          {dms && !compact && <p className="truncate font-mono text-xs text-muted">{dms}</p>}
        </div>
        <button
          type="button"
          onClick={copy}
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-fg-2 hover:bg-surface-3"
          aria-label="Koordinatı kopyala"
          title="Kopyala"
        >
          {copied ? <Check className="size-4 text-resolved" /> : <Copy className="size-4" />}
        </button>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <a
          href={googleMapsUrl(point)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-border bg-surface text-xs font-medium text-fg-2 hover:bg-surface-3"
        >
          <ExternalLink className="size-3.5" /> Google Haritalar
        </a>
        <a
          href={directionsUrl(point)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-accent text-xs font-medium text-accent-fg hover:brightness-110"
        >
          <Navigation className="size-3.5" /> Yol tarifi
        </a>
      </div>
    </div>
  );
}
