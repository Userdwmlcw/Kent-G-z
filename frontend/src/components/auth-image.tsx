"use client";

import { ImageOff } from "lucide-react";
import { useEffect, useState } from "react";
import { fetchAuthorizedBlob } from "@/lib/api";
import { cn } from "./ui/cn";
import { Skeleton } from "./ui/skeleton";

/** Oturum gerektiren fotoğrafları gösterir (Authorization başlığıyla indirip blob URL'e çevirir) */
export function AuthImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [state, setState] = useState<{ url: string | null; failed: boolean }>({ url: null, failed: false });

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | null = null;
    fetchAuthorizedBlob(src, controller.signal)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        setState({ url: objectUrl, failed: false });
      })
      .catch((error: unknown) => {
        if ((error as Error).name !== "AbortError") setState({ url: null, failed: true });
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);

  if (state.failed) {
    return (
      <div className={cn("flex items-center justify-center bg-surface-3 text-muted", className)} title="Görsel yüklenemedi">
        <ImageOff className="size-5" />
      </div>
    );
  }
  if (!state.url) return <Skeleton className={className} />;
  // eslint-disable-next-line @next/next/no-img-element -- blob URL, next/image optimizasyonu uygulanamaz
  return <img src={state.url} alt={alt} className={cn("object-cover", className)} />;
}
