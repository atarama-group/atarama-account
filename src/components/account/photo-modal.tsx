// Atarama Account — modal "Editar foto": sube, reemplaza o quita la foto de
// perfil (multipart → /api/profile/photo, bytea en la BD). Valida en cliente
// tipo y tamaño para fallar rápido; el servidor repite TODO de verdad
// (sniffing de los bytes incluido). Al guardar, router.refresh() re-renders
// el Resumen con la versión nueva de la foto.
'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Camera, ImageUp, Loader2, Trash2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Avatar } from './avatar';
import { useToast } from '@/hooks/use-toast';

const MAX_BYTES = 512 * 1024;
const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp'];

interface PhotoModalProps {
  username: string;
  hasPhoto: boolean;
  photoVersion: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function PhotoModal({
  username,
  hasPhoto,
  photoVersion,
  open,
  onOpenChange,
}: PhotoModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { toast } = useToast();
  const router = useRouter();

  // Al cerrar se olvida todo (y se revoca la URL de la vista previa).
  useEffect(() => {
    if (!open) {
      setFile(null);
      setPreview((current) => {
        if (current) URL.revokeObjectURL(current);
        return null;
      });
      setLocalError(null);
      setSubmitting(false);
    }
  }, [open]);

  const pick = (selected: File | null) => {
    setLocalError(null);
    if (!selected) {
      setFile(null);
      setPreview((current) => {
        if (current) URL.revokeObjectURL(current);
        return null;
      });
      return;
    }
    if (!ACCEPTED.includes(selected.type)) {
      setLocalError('Elige una imagen PNG, JPG o WEBP.');
      return;
    }
    if (selected.size > MAX_BYTES) {
      setLocalError('La imagen supera el máximo de 512 KB.');
      return;
    }
    setFile(selected);
    setPreview((current) => {
      if (current) URL.revokeObjectURL(current);
      return URL.createObjectURL(selected);
    });
  };

  const upload = async () => {
    if (!file) return;
    setSubmitting(true);
    try {
      const form = new FormData();
      form.append('photo', file);
      const res = await fetch('/api/profile/photo', { method: 'POST', body: form });
      const result = await res.json();
      if (!res.ok) {
        toast({ title: 'No se pudo guardar la foto', description: result.error, variant: 'destructive' });
        return;
      }
      onOpenChange(false);
      router.refresh(); // el Resumen vuelve a pintarse con la foto y versión nuevas
      toast({ title: 'Foto actualizada', description: 'Ya aparece en tu perfil.' });
    } catch {
      toast({ title: 'Error de conexión', description: 'Inténtalo de nuevo.', variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  const remove = async () => {
    setSubmitting(true);
    try {
      const res = await fetch('/api/profile/photo', { method: 'DELETE' });
      const result = await res.json();
      if (!res.ok) {
        toast({ title: 'No se pudo quitar la foto', description: result.error, variant: 'destructive' });
        return;
      }
      onOpenChange(false);
      router.refresh();
      toast({ title: 'Foto quitada', description: 'Tu perfil vuelve a mostrar tus iniciales.' });
    } catch {
      toast({ title: 'Error de conexión', description: 'Inténtalo de nuevo.', variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100">
              <Camera className="size-4.5 text-emerald-700" aria-hidden />
            </span>
            Foto de perfil
          </DialogTitle>
          <DialogDescription>
            PNG, JPG o WEBP de hasta 512 KB. Se guarda cifrada junto al resto de tus datos.
          </DialogDescription>
        </DialogHeader>

        {/* Vista previa: la elegida ahora mismo o la actual de la BD */}
        <div className="flex flex-col items-center gap-2 py-2">
          {preview ? (
            <img
              src={preview}
              alt="Vista previa de la foto elegida"
              className="size-20 rounded-full object-cover"
            />
          ) : (
            <Avatar username={username} hasPhoto={hasPhoto} photoVersion={photoVersion} size="lg" />
          )}
          <p className="text-xs text-muted-foreground">
            {preview ? 'Vista previa de la imagen elegida' : 'Esta es tu foto actual'}
          </p>
        </div>

        <label className="block cursor-pointer">
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            onChange={(e) => pick(e.target.files?.[0] ?? null)}
          />
          <span className="flex h-10 w-full items-center justify-center gap-2 rounded-md border bg-background px-4 text-sm font-medium shadow-sm transition-colors hover:bg-accent">
            <ImageUp className="size-4" aria-hidden />
            Elegir imagen
          </span>
        </label>

        {localError && <p className="text-xs font-medium text-destructive">{localError}</p>}

        <div className="flex flex-col gap-2">
          <Button onClick={() => void upload()} disabled={!file || submitting} className="w-full">
            {submitting ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <Camera className="size-4" aria-hidden />
            )}
            {submitting ? 'Guardando…' : 'Guardar foto'}
          </Button>
          {hasPhoto && (
            <Button
              variant="ghost"
              onClick={() => void remove()}
              disabled={submitting}
              className="w-full text-destructive hover:bg-red-50 hover:text-red-700"
            >
              <Trash2 className="size-4" aria-hidden />
              Quitar foto
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
