// PATCH /api/admin/users/[id] — edita una cuenta desde Admin · Usuarios.
//   username     → nuevo username (único y no reservado; se normaliza a minúsculas)
//   email        → correo de la cuenta ('' = quitarlo; único entre cuentas)
//   password     → nueva contraseña (mismas reglas que el registro; cierra sesiones)
//   role         → nuevo rol del escalafón (cierra sesiones; lo decide roles.ts)
//   suspended    → true suspende la cuenta, false la reactiva (cierra sesiones)
//   balanceCents → saldo de créditos NUEVO en céntimos (SOLO OWNER; auditoría
//                  v5.1): ajuste registrado en el LIBRO (fila type=adjust) y
//                  con aviso a la cuenta. Un admin o soporte que lo envíe
//                  recibe 403 aunque todo lo demás sea válido.
//
// Protección en capas:
//   1. rate limit por IP + sesión activa (cookie);
//   2. rol fresco del actor desde la BD: solo owner/admin pueden editar;
//   3. un admin JAMÁS edita a un owner (canEditTarget); un owner, a cualquiera;
//   4. roles: owner asigna cualquiera; un admin JAMÁS asigna admin ni owner
//      (canAssignRole) y NADIE cambia su propio rol;
//   5. suspensión: owner suspende a admins/soporte/usuarios — jamás a un owner
//      — y un admin solo a soporte/usuarios: los admins NO se suspenden entre
//      ellos (canSuspendTarget); nadie suspende su propia cuenta.
// Cada cambio queda en el historial de actividad de la cuenta editada.
import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import {
  canAssignRole,
  canEditTarget,
  canManageUsers,
  canSuspendTarget,
  ROLE_LABELS,
} from '@/lib/auth/roles';
import { hashPassword } from '@/lib/auth/password';
import { passesRule } from '@/lib/auth/password-strength';
import { verifyStepUp } from '@/lib/stepup';
import { adminEditSchema, RESERVED_USERNAMES } from '@/lib/auth/validation';
import { logActivity } from '@/lib/auth/activity';
import { notify } from '@/lib/notify';
import { revokeAllDbSessions, revokeOtherDbSessions } from '@/lib/auth/db-session';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';

const LIMIT = 30; // anti abuso: margen para ediciones en serie desde el panel
const WINDOW_MS = 60 * 1000;

/** Error 4xx con el campo implicado: la UI lo pinta bajo el input correcto. */
function fieldError(
  status: number,
  field: 'username' | 'email' | 'password' | 'role' | 'suspended' | 'balanceCents',
  message: string,
): NextResponse {
  return NextResponse.json({ error: message, field }, { status });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const blocked = await guardApi(request, 'admin-user-edit', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  const { id } = await params;

  const actor = await db.user.findUnique({
    where: { id: session.userId },
    select: { id: true, username: true, role: true, twoFactorEnabled: true, twoFactorSecret: true },
  });
  if (!actor) return jsonError(401, 'Sin sesión activa.');
  if (!canManageUsers(actor.role)) {
    return jsonError(403, 'Solo owner y admin pueden editar cuentas.');
  }

  const target = await db.user.findUnique({
    where: { id },
    select: { id: true, username: true, email: true, role: true, suspendedAt: true },
  });
  if (!target) return jsonError(404, 'Esa cuenta no existe.');
  if (!canEditTarget(actor.role, target.role)) {
    return jsonError(403, 'No puedes editar la cuenta de un owner.');
  }

  const body = await parseBody(request, adminEditSchema);
  if (body instanceof NextResponse) return body;

  // ── Saldo de créditos: PUERTA EXCLUSIVA DEL OWNER (auditoría v5.1) ────────
  // Se comprueba ANTES de procesar cualquier otro campo: un admin o soporte
  // que envíe balanceCents recibe 403 aunque el resto del cuerpo sea válido
  // (ni siquiera se mira). La protección NO depende de la UI: el modal oculta
  // la sección a los no-owner, pero el servidor es quien decide.
  if (body.balanceCents !== undefined && actor.role !== 'owner') {
    return fieldError(403, 'balanceCents', 'Solo el owner puede ajustar el saldo de créditos.');
  }

  // ── Step-up del ACTOR (política de 2FA) ────────────────────────────────────
  // Tocar credenciales, identidad, rol, suspensión o DINERO de otra cuenta
  // vuelve a pedir el segundo factor del staff: una sesión de owner/admin
  // robada NO basta para tomar cuentas ajenas. (Sin 2FA la acción pasa —
  // ver docs/2fa-acciones-sensibles.md.)
  const data: {
    username?: string;
    email?: string | null;
    passwordHash?: string;
    role?: string;
    suspendedAt?: Date | null;
  } = {};
  const changed: string[] = [];

  // ── Username: único y no reservado (mismas reglas que el registro) ────────
  if (body.username !== undefined && body.username !== target.username) {
    if (RESERVED_USERNAMES.has(body.username)) {
      return fieldError(409, 'username', 'Ese username no está disponible.');
    }
    const taken = await db.user.findUnique({
      where: { username: body.username },
      select: { id: true },
    });
    if (taken) {
      return fieldError(409, 'username', 'Ese username ya está en uso por otra cuenta.');
    }
    data.username = body.username;
    changed.push('usuario');
  }

  // ── Correo: '' = quitarlo; si se pone, único entre las demás cuentas ──────
  if (body.email !== undefined) {
    const email = body.email === '' ? null : body.email;
    if (email !== target.email) {
      if (email) {
        const taken = await db.user.findFirst({
          where: { email, id: { not: target.id } },
          select: { id: true },
        });
        if (taken) {
          return fieldError(409, 'email', 'Ese correo ya está en otra cuenta.');
        }
      }
      data.email = email;
      changed.push('correo');
    }
  }

  // ── Contraseña: mismas reglas que el registro, contra el username real ───
  if (body.password !== undefined) {
    if (!passesRule('username', body.password, target.username)) {
      return fieldError(
        400,
        'password',
        'La contraseña no puede contener el username de la cuenta.',
      );
    }
    data.passwordHash = await hashPassword(body.password);
    changed.push('contraseña');
  }

  // ── Rol: owner asigna cualquier rol; admin solo soporte y usuario. Nadie ──
  //    cambia su PROPIO rol (nadie se quita ni se da poderes a sí mismo).
  if (body.role !== undefined && body.role !== target.role) {
    if (target.id === actor.id) {
      return fieldError(403, 'role', 'No puedes cambiar tu propio rol.');
    }
    if (!canAssignRole(actor.role, body.role)) {
      return fieldError(
        403,
        'role',
        actor.role === 'admin'
          ? 'Como admin solo puedes asignar los roles Soporte y Usuario.'
          : 'No puedes asignar ese rol.',
      );
    }
    data.role = body.role;
    changed.push('rol');
  }

  // ── Suspensión: owner suspende admins/soporte/usuarios; admin solo ────────
  //    soporte y usuario (los admins NO se suspenden entre ellos) y nadie
  //    toca a un owner ni a sí mismo. false = reactivar la cuenta.
  if (body.suspended !== undefined && body.suspended !== (target.suspendedAt !== null)) {
    if (target.id === actor.id) {
      return fieldError(403, 'suspended', 'No puedes suspender tu propia cuenta.');
    }
    if (!canSuspendTarget(actor.role, target.role)) {
      return fieldError(
        403,
        'suspended',
        actor.role === 'admin'
          ? 'Como admin solo puedes suspender cuentas de soporte y usuario.'
          : 'Las cuentas owner no se pueden suspender.',
      );
    }
    data.suspendedAt = body.suspended ? new Date() : null;
    changed.push(body.suspended ? 'suspensión' : 'reactivación');
  }

  // El cliente solo envía cambios reales, pero por robustez: si no quedó nada
  // que aplicar (ni campos de cuenta ni saldo), respondemos OK tal cual.
  if (changed.length === 0 && body.balanceCents === undefined) {
    return NextResponse.json({
      ok: true,
      user: {
        id: target.id,
        username: target.username,
        email: target.email,
        role: target.role,
        suspendedAt: target.suspendedAt,
      },
      closedSessions: 0,
    });
  }

  // ── Step-up del ACTOR (política de 2FA) ────────────────────────────────────
  // Tocar credenciales, identidad, rol, suspensión o DINERO de otra cuenta
  // vuelve a pedir el segundo factor del staff: una sesión de owner/admin
  // robada NO basta para tomar cuentas ajenas. Va DESPUÉS de toda validación
  // (404/403/409) y justo antes de escribir: un 409 de unicidad no debe gastar
  // un código de recuperación del actor. (Sin 2FA la acción pasa — ver
  // docs/2fa-acciones-sensibles.md.)
  const stepUp = await verifyStepUp(actor, body.code);
  if (!stepUp.ok) return jsonError(403, stepUp.error);

  // Carrera: el índice único decide. P2002 → 409 claro por campo, nunca 500.
  let updated: {
    id: string;
    username: string;
    email: string | null;
    role: string;
    suspendedAt: Date | null;
  } = {
    id: target.id,
    username: target.username,
    email: target.email,
    role: target.role,
    suspendedAt: target.suspendedAt,
  };
  if (changed.length > 0) {
    try {
      updated = await db.user.update({
        where: { id: target.id },
        data,
        select: { id: true, username: true, email: true, role: true, suspendedAt: true },
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        const meta = (error as { meta?: { target?: readonly string[] } }).meta?.target ?? [];
        if (meta.some((t) => String(t).includes('email'))) {
          return fieldError(409, 'email', 'Ese correo ya está en otra cuenta.');
        }
        return fieldError(409, 'username', 'Ese username ya está en uso por otra cuenta.');
      }
      throw error;
    }
  }

  // ── Ajuste de saldo (solo owner): transacción interactiva ATÓMICA ──────────
  // El delta se calcula DENTRO de la transacción (la cuenta puede haber
  // cambiado por gastos/recargas entre la lectura y aquí: setear «saldo = X»
  // es correcto aunque un gasto caiga en medio). El ajuste deja fila en el
  // LIBRO (type=adjust, con quién lo hizo y de cuánto a cuánto) y aviso en el
  // historial de la cuenta. Sin guardia de fondos: el owner puede dejar el
  // saldo negativo a propósito (deuda que bloquea el gasto).
  let adjustedCents: number | null = null;
  if (body.balanceCents !== undefined) {
    const wanted = body.balanceCents;
    const isSelf = target.id === actor.id;
    adjustedCents = await db.$transaction(async (tx) => {
      const account = await tx.creditAccount.findUnique({ where: { userId: target.id } });
      const current = account?.balanceCents ?? 0;
      const delta = wanted - current;
      if (delta === 0) return current;
      await tx.creditTransaction.create({
        data: {
          userId: target.id,
          type: 'adjust',
          status: 'confirmed',
          amountCents: delta,
          sourceApp: 'Ajuste manual del owner',
          externalReference: `adjust:${randomUUID()}`,
          detail: `Saldo ajustado desde el panel por el owner @${actor.username}: S/ ${(current / 100).toFixed(2)} → S/ ${(wanted / 100).toFixed(2)}`,
          confirmedAt: new Date(),
        },
      });
      const account2 = await tx.creditAccount.upsert({
        where: { userId: target.id },
        create: { userId: target.id, balanceCents: wanted },
        update: { balanceCents: { increment: delta } },
      });
      await tx.activityLog.create({
        data: {
          userId: target.id,
          type: 'credit_adjust',
          detail: isSelf
            ? `Ajustaste tu propio saldo de créditos a S/ ${(wanted / 100).toFixed(2)} desde el panel`
            : `El owner @${actor.username} ajustó tu saldo de créditos a S/ ${(wanted / 100).toFixed(2)}`,
        },
      });
      return account2.balanceCents;
    });
  }

  // Contraseña nueva: fuera sesiones. Si el editado es el propio actor
  // (se cambió a sí mismo desde el panel), conservamos SU sesión actual;
  // si es otra cuenta, quedan todas cerradas: nadie sigue con la vieja.
  let closedSessions = 0;
  if (data.passwordHash) {
    closedSessions =
      target.id === actor.id
        ? await revokeOtherDbSessions(target.id, session.jti)
        : await revokeAllDbSessions(target.id);
  }
  // Rol nuevo: también fuera sesiones (el cambio de poderes se aplica al
  // instante; ningún token viejo sigue valiendo con el rol anterior).
  if (data.role) {
    closedSessions = await revokeAllDbSessions(target.id);
  }
  // Suspensión: fuera TODAS las sesiones al instante — y como getSession
  // comprueba suspendedAt, tampoco valdría ningún token que se colara.
  // Reactivar no restaura sesiones: la cuenta vuelve a entrar con login nuevo.
  if (data.suspendedAt) {
    closedSessions = await revokeAllDbSessions(target.id);
  }

  // Testigo en el historial de la CUENTA EDITADA: siempre se sabe quién tocó.
  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  const own = target.id === actor.id;
  const dataFields = changed.filter((c) => c === 'usuario' || c === 'correo');
  if (dataFields.length > 0) {
    await logActivity({
      admin: true,
      userId: target.id,
      actorId: actor.id,
      type: 'profile_updated',
      detail: own
        ? `Actualizaste ${dataFields.join(' y ')} desde el panel`
        : `El staff @${actor.username} actualizó ${dataFields.join(' y ')}`,
      ip,
      userAgent,
    });
  }
  if (data.passwordHash) {
    await logActivity({
      admin: true,
      userId: target.id,
      actorId: actor.id,
      type: 'password_changed',
      detail: `${
        own
          ? 'Actualizaste tu contraseña desde el panel'
          : `Nueva contraseña establecida por el staff @${actor.username}`
      }${
        closedSessions > 0
          ? ` · ${closedSessions} ${closedSessions === 1 ? 'sesión cerrada' : 'sesiones cerradas'}`
          : ''
      }`,
      ip,
      userAgent,
    });
    // Notificación de seguridad (v6.9): SIEMPRE sale cuando el staff fijó la
    // contraseña de OTRO (el usuario debe saber que su acceso cambió y que
    // sus sesiones fueron cerradas). La propia (own) ya avisa por la ruta
    // normal de cambio de contraseña.
    if (!own) {
      void notify({
        userId: target.id,
        kind: 'password_changed_by_staff',
        detail: `asignada por el staff @${actor.username}`,
      });
    }
  }
  if (data.role) {
    await logActivity({
      admin: true,
      userId: target.id,
      actorId: actor.id,
      type: 'role_changed',
      detail: `El staff @${actor.username} te asignó el rol ${ROLE_LABELS[data.role as keyof typeof ROLE_LABELS] ?? data.role}${
        closedSessions > 0 ? ` · tus sesiones fueron cerradas` : ''
      }`,
      ip,
      userAgent,
    });
  }
  if (data.suspendedAt !== undefined) {
    await logActivity({
      admin: true,
      userId: target.id,
      actorId: actor.id,
      type: data.suspendedAt ? 'account_suspended' : 'account_unsuspended',
      detail: data.suspendedAt
        ? `El staff @${actor.username} suspendió tu cuenta${
            closedSessions > 0 ? ' · tus sesiones fueron cerradas' : ''
          }`
        : `El staff @${actor.username} reactivó tu cuenta`,
      ip,
      userAgent,
    });
    // Aviso de seguridad (v6.9): SIEMPRE sale si la cuenta tiene correo
    // verificado — suspendida o recuperada, el usuario debe enterarse.
    void notify({
      userId: target.id,
      kind: data.suspendedAt ? 'account_suspended' : 'account_unsuspended',
      detail: data.suspendedAt ? `suspendida por el staff @${actor.username}` : '',
    });
  }

  return NextResponse.json({
    ok: true,
    user: updated,
    closedSessions,
    ...(adjustedCents !== null ? { balanceCents: adjustedCents } : {}),
  });
}
