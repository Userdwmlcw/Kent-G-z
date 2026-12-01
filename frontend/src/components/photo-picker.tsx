"use client";

import { Camera, ImagePlus, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { compressImage } from "@/lib/image";
import { cn } from "./ui/cn";

/** Kamera/galeriden fotoğraf seçimi + önizleme. Fotoğraflar yüklenmeden önce küçültülür. */
export function PhotoPicker({
  files,
  onChange,
  max = 5,
  label = "Fotoğraf ekle",
  required = false,
  cameraOnly = false,
}: {
  /** true: telefonda doğrudan arka kamera açılır (saha); false: kamera veya galeri seçilebilir */
  cameraOnly?: boolean;
  files: File[];
  onChange: (files: File[]) => void;
  max?: number;
  label?: string;
  required?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  const add = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setBusy(true);
    const picked = Array.from(list).slice(0, max - files.length);
    const compressed = await Promise.all(picked.map((f) => compressImage(f)));
    onChange([...files, ...compressed]);
    setBusy(false);
    if (inputRef.current) inputRef.current.value = "";
  };

  return (
    <div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {previews.map((url, i) => (
          <div key={url} className="relative aspect-square overflow-hidden rounded-lg border border-border">
            {/* eslint-disable-next-line @next/next/no-img-element -- yerel önizleme */}
            <img src={url} alt={`Seçilen fotoğraf ${i + 1}`} className="size-full object-cover" />
            <button
              type="button"
              onClick={() => onChange(files.filter((_, j) => j !== i))}
              className="absolute right-1 top-1 flex size-6 items-center justify-center rounded-full bg-black/65 text-white"
              aria-label={`${i + 1}. fotoğrafı kaldır`}
            >
              <X className="size-3.5" />
            </button>
          </div>
        ))}
        {files.length < max && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            className={cn(
              "flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed text-xs font-medium transition",
              required && files.length === 0 ? "border-accent text-accent" : "border-border-strong text-muted hover:border-accent hover:text-accent",
            )}
          >
            {busy ? (
              <span className="size-5 animate-spin rounded-full border-2 border-current border-t-transparent" />
            ) : files.length === 0 ? (
              <Camera className="size-6" />
            ) : (
              <ImagePlus className="size-6" />
            )}
            <span className="px-1 text-center">{files.length === 0 ? label : "Ekle"}</span>
          </button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture={cameraOnly ? "environment" : undefined}
        multiple
        className="sr-only"
        onChange={(e) => void add(e.target.files)}
        aria-label={label}
      />
      <p className="mt-1.5 text-xs text-muted">
        {files.length}/{max} fotoğraf · Konum ve cihaz bilgisi (EXIF) sunucuda otomatik silinir.
      </p>
    </div>
  );
}
