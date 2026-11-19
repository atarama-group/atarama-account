// Atarama Account — generador: slider de caracteres + ver + copiar + regenerar
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { useToast } from '@/hooks/use-toast';

const MIN = 8;
const MAX = 64;
const DEFAULT_LENGTH = 16;

interface GeneratedPasswordProps {
  onChange: (password: string) => void;
}

/** Fuerza estimada según longitud (el contenido ya es aleatorio por diseño). */
function strengthOf(length: number): { label: string; className: string } {
  if (length < 12) return { label: 'Buena', className: 'text-amber-600' };
  if (length < 20) return { label: 'Fuerte', className: 'text-emerald-600' };
  return { label: 'Muy fuerte', className: 'text-emerald-700 font-semibold' };
}

export function GeneratedPassword({ onChange }: GeneratedPasswordProps) {
  const [length, setLength] = useState(DEFAULT_LENGTH);
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();
  // La longitud vigente: el slider dispara varias peticiones al moverse y las
  // respuestas pueden llegar DESORDENADAS — sin esto, la contraseña en pantalla
  // podría no coincidir con el número que muestra el slider (y es la que viaja
  // al registro).
  const latestLength = useRef(DEFAULT_LENGTH);

  // El servidor genera la contraseña: pedimos una nueva a su endpoint dedicado.
  const regenerate = useCallback(
    async (chars: number) => {
      try {
        const res = await fetch(`/api/auth/suggest?length=${chars}`);
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (latestLength.current !== chars) return; // respuesta vieja: se descarta
        setPassword(data.password);
        onChange(data.password);
      } catch {
        toast({ title: 'No se pudo generar', description: 'Inténtalo de nuevo.', variant: 'destructive' });
      }
    },
    [onChange, toast],
  );

  // Regenera al montar y al cambiar la longitud — CON DEBOUNCE: arrastrar el
  // slider no dispara una petición por paso, solo una al descansar 300 ms.
  useEffect(() => {
    latestLength.current = length;
    const timer = setTimeout(() => void regenerate(length), 300);
    return () => clearTimeout(timer);
  }, [length, regenerate]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      toast({ title: 'Contraseña copiada', description: 'Guárdala en un lugar seguro.' });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Portapapeles puede estar bloqueado (permiso/http): nunca en silencio.
      toast({
        title: 'No se pudo copiar',
        description: 'Cópiala a mano: selecciónala y usa Ctrl+C.',
        variant: 'destructive',
      });
    }
  };

  const strength = strengthOf(length);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Label>Contraseña creada por Atarama</Label>
        <span className={`text-xs ${strength.className}`}>Seguridad: {strength.label}</span>
      </div>

      <div className="flex gap-2">
        <Input
          readOnly
          value={password}
          type={visible ? 'text' : 'password'}
          className="font-mono"
          aria-label="Contraseña generada"
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Ocultar contraseña' : 'Ver contraseña'}
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </Button>
        <Button type="button" variant="outline" size="icon" onClick={copy} aria-label="Copiar contraseña">
          {copied ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => void regenerate(length)}
          aria-label="Generar otra contraseña"
        >
          <RefreshCw className="size-4" />
        </Button>
      </div>

      <div className="space-y-2">
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>Caracteres</span>
          <span className="font-mono font-semibold text-foreground">{length}</span>
        </div>
        <Slider
          value={[length]}
          onValueChange={([v]) => setLength(v)}
          min={MIN}
          max={MAX}
          step={1}
          aria-label="Longitud de la contraseña"
        />
        <p className="text-xs text-muted-foreground">
          Mueve el deslizador: más caracteres, más difícil de adivinar.
        </p>
      </div>
    </div>
  );
}
