// Atarama Account — contraseña escrita por el usuario: reglas en vivo + medidor
'use client';

import { useState } from 'react';
import { Check, Eye, EyeOff, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  MAX_PASSWORD_LENGTH,
  PASSWORD_RULES,
  STRENGTH_LEVELS,
  passesRule,
  passwordScore,
} from '@/lib/auth/password-strength';

interface ManualPasswordProps {
  value: string;
  onChange: (value: string) => void;
  username: string;
  /** id del input (único por página si se usa más de una vez) */
  id?: string;
  /** etiqueta sobre el campo */
  label?: string;
}

export function ManualPassword({
  value,
  onChange,
  username,
  id = 'register-password',
  label = 'Tu contraseña',
}: ManualPasswordProps) {
  const [visible, setVisible] = useState(false);
  const score = passwordScore(value);
  const level = STRENGTH_LEVELS[score];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Label htmlFor={id}>{label}</Label>
        {value && (
          <span className={`text-xs ${level.text}`}>Seguridad: {level.label}</span>
        )}
      </div>

      <div className="flex gap-2">
        <Input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          type={visible ? 'text' : 'password'}
          className="font-mono"
          autoComplete="new-password"
          maxLength={MAX_PASSWORD_LENGTH}
          placeholder="Escríbela aquí"
          required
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
      </div>

      {/* Medidor: 5 segmentos según la fuerza estimada */}
      <div className="flex gap-1" aria-hidden>
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className={`h-1.5 flex-1 rounded-full transition-colors ${
              i < score ? level.bar : 'bg-muted'
            }`}
          />
        ))}
      </div>

      {/* Reglas en vivo (misma fuente que el servidor) */}
      <ul className="grid grid-cols-1 gap-1 text-xs sm:grid-cols-2">
        {PASSWORD_RULES.map((rule) => {
          const ok = passesRule(rule.id, value, username);
          return (
            <li
              key={rule.id}
              className={`flex items-center gap-1.5 ${
                ok ? 'text-emerald-600' : 'text-muted-foreground'
              }`}
            >
              {ok ? <Check className="size-3.5 shrink-0" /> : <X className="size-3.5 shrink-0" />}
              {rule.label}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
