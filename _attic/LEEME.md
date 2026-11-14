# Cuarentena de migración abandonada (auditoría v4 · hallazgo H4)

Estos 43 ficheros aparecieron SIN trackear en el árbol (un `my-account`
duplicado con su propio middleware y un kit de shadcn/ui completo):

- `src/app/my-account/**` — árbol de rutas MUERTO: el panel vive en `/panel`
  desde el commit 8216a9e. Sus páginas usaban APIs viejas de las vistas
  (`SummaryViewProps` sin email/hasPhoto/photoVersion, `AdminUsersViewProps`
  sin actorId/actorRole) y NO compilaban.
- `src/middleware.ts` — HIJACK de routing: con sesión manda a `/my-account`
  (árbol roto) y protegía solo ese árbol, no `/panel`. Nunca estuvo
  committeado ni activo en producción (el build no lo incluyó al estar el
  árbol roto... y su contenido choca con el diseño actual).
- `src/components/ui/*` (32 ficheros) + `src/hooks/use-mobile.ts` +
  `tailwind.config.ts` + `src/components/account/account-view.tsx` +
  `sessions-card.tsx` — kit completo de scaffold que NADA importa (verificado
  por import exacto contra los ficheros trackeados) y que rompe `tsc`
  (dependencias radix inexistentes en package.json).

Verificación previa a la cuarentena: cero importaciones exactas desde el
código trackeado; tsc --noEmit vuelve a quedar limpio tras moverlos; build OK.

Si alguna parte interesara rescatar, está intacta aquí bajo su misma ruta.
