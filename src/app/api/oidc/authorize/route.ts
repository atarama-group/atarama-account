// /api/oidc/authorize — el PRIMER paso del inicio de sesión federado (OIDC).
//   GET  → valida la petición de la app hermana (cliente vivo, redirect_uri
//          EXACTO entre las registradas, response_type=code, scope ⊆
//          {openid, profile}, PKCE S256 opcional) y manda al usuario a la
//          pantalla de consentimiento /autorizar. Sin sesión → portada con
//          ?next= para volver aquí al entrar (SSO real: si ya está dentro,
//          jamás pide la contraseña).
//   POST → la decisión del usuario ("Autorizar") desde /autorizar:
//          revalida TODO en el servidor, crea el código (5 min, un uso) y
//          devuelve la URL de retorno con ?code=…&state=…
//
// Seguridad:
//   · Un redirect_uri que no esté registrado al 100 % NUNCA recibe nada:
//     errores de cliente/redirect se muestran aquí, no se redirigen.
//   · El código se crea por HASH: un dump de la BD no entrega códigos válidos.
//   · La decisión se toma con sesión FRESCA de la BD (una cuenta suspendida
//     no autoriza nada).
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { guardApi, jsonError, clientIp } from '@/lib/auth/guard';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { notify } from '@/lib/notify';
import { describeUserAgent } from '@/lib/user-agent';
import { activeClientByClientId, touchClientAuth } from '@/lib/oidc/clients';
import {
  issueCode,
  baseUrlOf,
  purgeExpiredOidc,
  hasAuthorization,
  recordAuthorization,
} from '@/lib/oidc/flow';
import { parseAuthorizeRequest } from '@/lib/oidc/authorize';

const LIMIT_GET = 60; // navegaciones normales + apps reintentando
const LIMIT_POST = 10; // consents: un par por usuario y minuto
const WINDOW_MS = 60 * 1000;

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'oidc-authorize', LIMIT_GET, WINDOW_MS);
  if (blocked) return blocked;

  // Retención (best-effort, jamás bloquea el flujo): cada authorize limpia los
  // códigos y access tokens VENCIDOS de hace días — índices por expiresAt.
  await purgeExpiredOidc().catch(() => undefined);

  const url = new URL(request.url);
  const clientId = url.searchParams.get('client_id') ?? '';
  const client = await activeClientByClientId(clientId);
  if (!client) return jsonError(400, 'Cliente OIDC desconocido o revocado.');

  const parsed = parseAuthorizeRequest(url.searchParams, client);
  if (!parsed.ok) {
    if (parsed.redirectTo) return NextResponse.redirect(parsed.redirectTo, 302);
    return jsonError(400, parsed.htmlError);
  }

  const session = await getSession();
  if (!session) {
    // SSO: tras entrar en la portada, vuelve EXACTAMENTE aquí (cookie Lax).
    // Redirect ABSOLUTO con la base de la cabecera Host (request.url puede
    // traer el host de binding, p. ej. 0.0.0.0, y no el público).
    const base = baseUrlOf(request);
    const back = `/api/oidc/authorize${url.search}`;
    return NextResponse.redirect(`${base}/?next=${encodeURIComponent(back)}`, 302);
  }

  // SSO silencioso: si este usuario YA autorizó a esta app, el código se
  // entrega directamente — sin consentimiento repetido (como Google con las
  // apps conocidas). La sesión ya viene fresca de BD (suspendidas fuera) y la
  // petición ya está validada al 100 %; «Desconectar» en el panel borra la
  // fila y devuelve el consentimiento al siguiente login.
  if (await hasAuthorization(parsed.req.clientId, session.userId)) {
    const { code } = await issueCode({
      clientId: parsed.req.clientId,
      userId: session.userId,
      redirectUri: parsed.req.redirectUri,
      scope: parsed.req.scope,
      nonce: parsed.req.nonce,
      codeChallenge: parsed.req.codeChallenge,
    });
    await touchClientAuth(client.id);
    await recordAuthorization(parsed.req.clientId, session.userId);
    const ip = clientIp(request);
    const userAgent = request.headers.get('user-agent') ?? '';
    await logActivity({
      userId: session.userId,
      type: 'oidc_login',
      detail: `Entraste en «${client.name}» con tu cuenta de Atarama Account (autorización previa) · ${activityDetail(describeUserAgent(userAgent), ip)}`,
      ip,
      userAgent,
    });
    const target = new URL(parsed.req.redirectUri);
    const sep = target.search ? '&' : '?';
    const extra = new URLSearchParams({ code });
    if (parsed.req.state) extra.set('state', parsed.req.state);
    return NextResponse.redirect(`${parsed.req.redirectUri}${sep}${extra.toString()}`, 302);
  }

  // Primera vez: a la pantalla de consentimiento con los parámetros ya validados.
  return NextResponse.redirect(`${baseUrlOf(request)}/autorizar${url.search}`, 302);
}

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'oidc-authorize-post', LIMIT_POST, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  // Cuerpo JSON CON TOPE (el consentimiento manda unos pocos KB): sin él, un
  // POST gigantesco reservaría memoria sin control (auto-DoS barato).
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > 64 * 1024) return jsonError(413, 'Cuerpo demasiado grande.');
  const rawBody = await request.text().catch(() => null);
  if (rawBody === null || Buffer.byteLength(rawBody) > 64 * 1024) {
    return jsonError(413, 'Cuerpo demasiado grande.');
  }
  let body: Record<string, unknown> | null = null;
  try {
    body = JSON.parse(rawBody) as Record<string, unknown> | null;
  } catch {
    body = null;
  }
  if (!body) return jsonError(400, 'Cuerpo inválido.');

  const client = await activeClientByClientId(body.clientId);
  if (!client) return jsonError(400, 'Cliente OIDC desconocido o revocado.');

  const params = new URLSearchParams();
  // El cliente de consentimiento envía camelCase; aceptamos también las
  // snake_case de la spec por comodidad de pruebas.
  const keyMap: Record<string, string> = {
    clientId: 'client_id',
    client_id: 'client_id',
    redirectUri: 'redirect_uri',
    redirect_uri: 'redirect_uri',
    scope: 'scope',
    state: 'state',
    nonce: 'nonce',
    codeChallenge: 'code_challenge',
    code_challenge: 'code_challenge',
    codeChallengeMethod: 'code_challenge_method',
    code_challenge_method: 'code_challenge_method',
  };
  for (const [key, value] of Object.entries(body)) {
    const target = keyMap[key];
    if (target && typeof value === 'string' && value !== '') params.set(target, value);
  }
  // El consentimiento ya pasó el GET authorize: response_type va implícito
  // y el método PKCE es S256 (lo impuso el GET si hubo challenge).
  if (!params.get('response_type')) params.set('response_type', 'code');
  if (params.get('code_challenge') && !params.get('code_challenge_method')) {
    params.set('code_challenge_method', 'S256');
  }
  const parsed = parseAuthorizeRequest(params, client);
  if (!parsed.ok) return jsonError(400, parsed.redirectTo ? 'Petición inválida: revisa scope y PKCE.' : parsed.htmlError);

  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { id: true, username: true, suspendedAt: true },
  });
  if (!me || me.suspendedAt) return jsonError(401, 'Sin sesión activa.');

  const { code } = await issueCode({
    clientId: parsed.req.clientId,
    userId: me.id,
    redirectUri: parsed.req.redirectUri,
    scope: parsed.req.scope,
    nonce: parsed.req.nonce,
    codeChallenge: parsed.req.codeChallenge,
  });
  await touchClientAuth(client.id);
  // «Aplicaciones conectadas»: el consentimiento explícito crea/renueva la
  // fila — la próxima vez no habrá pantalla (SSO silencioso).
  // Primera autorización (v6.9): se comprueba ANTES de registrarla — si la
  // fila acaba de crearse, es la primera vez que esta cuenta da permiso a
  // esta app y el usuario recibe el aviso por correo (categoría apps).
  const firstAuth = !(await hasAuthorization(parsed.req.clientId, me.id));
  await recordAuthorization(parsed.req.clientId, me.id);
  if (firstAuth) {
    void notify({ userId: me.id, kind: 'app_first_auth', detail: client.name });
  }

  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  await logActivity({
    userId: me.id,
    type: 'oidc_login',
    detail: `Autorizaste «${client.name}» — entraste con tu cuenta de Atarama Account · ${activityDetail(describeUserAgent(userAgent), ip)}`,
    ip,
    userAgent,
  });

  const target = new URL(parsed.req.redirectUri);
  const sep = target.search ? '&' : '?';
  const extra = new URLSearchParams({ code });
  if (parsed.req.state) extra.set('state', parsed.req.state);
  return NextResponse.json(
    { redirect: `${parsed.req.redirectUri}${sep}${extra.toString()}` },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
