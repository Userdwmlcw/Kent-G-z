"use client";

import { CheckCircle2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { PhotoPicker } from "@/components/photo-picker";
import { Button } from "@/components/ui/button";
import { Label, Textarea } from "@/components/ui/input";
import { Notice } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/api";
import { useResolveTask } from "@/lib/queries";
import type { FieldTask } from "@/lib/types";

/** "Onarım Tamamlandı" alt sayfası: sonrası fotoğrafı (zorunlu) + not */
export function ResolveSheet({ task, onClose }: { task: FieldTask; onClose: () => void }) {
  const toast = useToast();
  const resolve = useResolveTask();
  const [after, setAfter] = useState<File[]>([]);
  const [before, setBefore] = useState<File[]>([]);
  const [note, setNote] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const canSubmit = after.length > 0 && note.trim().length >= 10;

  const submit = () =>
    resolve.mutate(
      { id: task.id, version: task.version, note: note.trim(), afterPhotos: after, beforePhotos: before },
      {
        onSuccess: (r) => {
          toast({
            tone: "success",
            title: "Onarım tamamlandı",
            description: `${r.issue.trackingCode} kapatıldı · ${r.notifiedCitizenCount} vatandaşa bildirim gitti.`,
          });
          onClose();
        },
      },
    );

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="resolve-title">
      <div className="scrollbar-thin max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-surface p-5 shadow-2xl sm:rounded-2xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 id="resolve-title" className="text-lg font-bold text-fg">
              Onarım tamamlandı
            </h2>
            <p className="text-sm text-muted">
              {task.category.nameTr} · <span className="font-mono">{task.trackingCode}</span>
            </p>
          </div>
          <button onClick={onClose} aria-label="Kapat" className="rounded-md p-1 text-muted hover:bg-surface-3">
            <X className="size-5" />
          </button>
        </div>
        <div className="space-y-5">
          <div>
            <Label>Çözüm sonrası fotoğraf *</Label>
            <PhotoPicker files={after} onChange={setAfter} max={3} label="Fotoğraf çek" required cameraOnly />
          </div>
          <div>
            <Label hint="isteğe bağlı">Müdahale öncesi fotoğraf</Label>
            <PhotoPicker files={before} onChange={setBefore} max={2} label="Öncesi" cameraOnly />
          </div>
          <div>
            <Label htmlFor="note" hint={`${note.trim().length}/10+`}>
              Yapılan iş *
            </Label>
            <Textarea
              id="note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={2000}
              placeholder="Örn. Çukur kesilerek sıcak asfaltla yamandı, alan temizlendi."
            />
          </div>
          {resolve.error && <Notice tone="danger">{errorMessage(resolve.error)}</Notice>}
          <Button variant="success" size="lg" className="w-full" disabled={!canSubmit} loading={resolve.isPending} onClick={submit}>
            <CheckCircle2 className="size-5" /> İşi kapat ve vatandaşa bildir
          </Button>
          {!canSubmit && (
            <p className="text-center text-xs text-muted">En az bir sonrası fotoğrafı ve 10 karakterlik açıklama gerekli.</p>
          )}
        </div>
      </div>
    </div>
  );
}
