// /autorizar — pantalla de CONSENTIMIENTO del inicio de sesión federado (OIDC).
// «La app X quiere usar tu cuenta de Atarama Account»: el usuario ve QUÉ se
// comparte (identificador, nombre, imagen y rol) y decide. El servidor re-
// valida TODOS los parámetros aquí también (la URL del navegador no es
// autoridad: mismo parser y mismas reglas que la API authorize).
// Ruta de primer nivel (fuera de /panel): llega una navegación desde OTRA app.
import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getSessionUserId } from '@/lib/auth/session';
import { activeClientByClientId } from '@/lib/oidc/clients';
import { parseAuthorizeRequest } from '@/lib/oidc/authorize';
import { AutorizarClient, type AutorizarData } from './autorizar-client';

export const dynamic = 'force-dynamic'; // sesión fresca + CSP/nonce

export default async function AutorizarPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first) params.set(key, first);
  }

  const client = await activeClientByClientId(params.get('client_id'));
  if (!client) {
    return <AutorizarClient data={null} error="La aplicación no existe o fue revocada por el owner." />;
  }

  const parsed = parseAuthorizeRequest(params, client);
  if (!parsed.ok) {
    if (parsed.redirectTo) redirect(parsed.redirectTo); // error OIDC a la app
    return <AutorizarClient data={null} error={parsed.htmlError} />;
  }

  const userId = await getSessionUserId();
  if (!userId) {
    // Sin sesión: portada con ?next → al entrar, vuelve al authorize completo.
    const back = `/api/oidc/authorize?${params.toString()}`;
    redirect(`/?next=${encodeURIComponent(back)}`);
  }

  const me = await db.user.findUnique({
    where: { id: userId },
    select: { username: true, suspendedAt: true },
  });
  if (!me || me.suspendedAt) {
    redirect(`/?next=${encodeURIComponent(`/api/oidc/authorize?${params.toString()}`)}`);
  }

  const data: AutorizarData = {
    appName: client.name,
    username: me.username,
    redirectUri: parsed.req.redirectUri,
    scope: parsed.req.scope,
    state: parsed.req.state,
    nonce: parsed.req.nonce,
    codeChallenge: parsed.req.codeChallenge,
  };
  return <AutorizarClient data={data} error={null} />;
}
