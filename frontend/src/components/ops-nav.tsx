"use client";

import { HeartPulse, Map, Plane, Trash2, Video } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "./ui/cn";

const LINKS = [
  { href: "/komuta", label: "Komuta Haritası", icon: Map },
  { href: "/kameralar", label: "Kameralar", icon: Video },
  { href: "/atik", label: "Atık", icon: Trash2 },
  { href: "/drone", label: "Drone", icon: Plane },
  { href: "/rapor", label: "Kent Sağlığı", icon: HeartPulse },
];

/** Merkez ekranları arasında geçiş */
export function OpsNav({ className }: { className?: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Merkez ekranları" className={cn("flex rounded-lg bg-surface-3 p-1", className)}>
      {LINKS.map(({ href, label, icon: Icon }) => {
        const active = pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition",
              active ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg",
            )}
          >
            <Icon className="size-3.5" />
            <span className="hidden xl:inline">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
