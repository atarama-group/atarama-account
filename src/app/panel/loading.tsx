// Atarama Account — esqueleto de carga del panel. Next muestra ESTE componente
// al instante mientras el servidor renderiza la sección destino (cualquier
// /panel/*): el clic NUNCA se siente muerto — se ve el esqueleto de una vez y
// la barra lateral muestra su spinner por enlace (useLinkStatus).
export default function PanelLoading() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b bg-background/95 backdrop-blur">
        <div className="flex h-16 w-full items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2">
            <div className="size-6 rounded-full bg-muted animate-pulse" aria-hidden />
            <div className="h-5 w-40 rounded bg-muted animate-pulse" aria-hidden />
          </div>
          <div className="h-8 w-24 rounded-md bg-muted animate-pulse" aria-hidden />
        </div>
      </header>

      <div className="flex w-full flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:flex-row md:py-8 lg:px-8">
        {/* Barra lateral esqueleto: mismas medidas que la real (no salta el layout) */}
        <nav
          aria-hidden
          className="flex gap-1.5 overflow-x-auto md:w-60 md:shrink-0 md:flex-col md:gap-1 md:self-start md:sticky md:top-24"
        >
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="h-9 rounded-lg bg-muted/70 animate-pulse"
              style={{ width: i === 0 ? '55%' : '80%' }}
            />
          ))}
        </nav>

        <div className="min-w-0 flex-1 space-y-6">
          <div className="h-8 w-56 rounded bg-muted animate-pulse" aria-hidden />
          <div className="h-36 rounded-xl border bg-card animate-pulse" aria-hidden />
          <div className="h-64 rounded-xl border bg-card animate-pulse" aria-hidden />
        </div>
      </div>
    </div>
  );
}
