// Atarama Account — rejilla de códigos de recuperación mostrados UNA sola vez.
// Compartida por el alta de 2FA y por la regeneración de códigos.
'use client';

import { useState } from 'react';
import { Check, Copy, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface RecoveryCodesGridProps {
  codes: string[];
}

export function RecoveryCodesGrid({ codes }: RecoveryCodesGridProps) {
  const [copied, setCopied] = useState(false);

  const copyAll = async () => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // portapapeles bloqueado: el usuario puede copiarlas a mano
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/50 p-3 sm:grid-cols-2">
        {codes.map((code) => (
          <code key={code} className="text-center font-mono text-sm font-semibold tracking-wide">
            {code}
          </code>
        ))}
      </div>
      <p className="flex items-start gap-1.5 text-xs text-amber-600">
        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        <span>
          Guarda estos códigos en un lugar seguro (gestor de contraseñas, papel…). Cada uno vale
          para entrar una sola vez si no tienes tu app autenticadora y{' '}
          <span className="font-semibold">no volverán a mostrarse</span>.
        </span>
      </p>
      <Button type="button" variant="outline" className="w-full" onClick={copyAll}>
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
        {copied ? 'Copiados' : 'Copiar los 10 códigos'}
      </Button>
    </div>
  );
}
