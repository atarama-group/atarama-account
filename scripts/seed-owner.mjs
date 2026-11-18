#!/usr/bin/env node
// Atarama Account — crea (o repara) la cuenta owner "owner" en la BD objetivo.
//
// Por qué existe: desde v6.8 el registro público RECHAZA el username "owner"
// (la promoción por username era una carrera de bootstrap), así que este
// script — que escribe DIRECTO a la BD, sin pasar por la API — es la única
// puerta del dueño. Crea la cuenta de forma segura incluso antes de que el
// deploy sea público, con contraseña generada por el sistema.
//
// Uso:
//   bun run owner:seed                                # usa DATABASE_URL de .env
//   DATABASE_URL="postgresql://..." node scripts/seed-owner.mjs   # otra BD
//   node scripts/seed-owner.mjs --reset               # nueva contraseña
//
// La contraseña se muestra UNA sola vez: guárdala en un gestor.
import { readFileSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const OWNER_USERNAME = 'owner';
const BCRYPT_COST = 12;
const LENGTH = 20;

// 1) DATABASE_URL: primero el entorno (para apuntar a otra BD); si no, .env.
if (!process.env.DATABASE_URL) {
  try {
    const raw = readFileSync(new URL('../.env', import.meta.url), 'utf8');
    const m = raw.match(/^\s*DATABASE_URL\s*=\s*"?(.*?)"?\s*$/m);
    if (m) process.env.DATABASE_URL = m[1];
  } catch {
    /* sin .env */
  }
}
if (!process.env.DATABASE_URL) {
  console.error('Falta DATABASE_URL: pásala en el entorno o déjala en .env');
  process.exit(1);
}

// 2) Contraseña generada como en la app (sin caracteres ambiguos l/I/1/O/0).
const CHARS = [
  'ABCDEFGHJKLMNPQRSTUVWXYZ',
  'abcdefghijkmnpqrstuvwxyz',
  '23456789',
  '!@#$%&*+-=?',
];
const pick = (set) => set[randomInt(set.length)];
function generatePassword() {
  const all = CHARS.join('');
  const chars = CHARS.map(pick); // al menos un carácter de cada tipo
  while (chars.length < LENGTH) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

const reset = process.argv.includes('--reset');
const db = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });

try {
  const owner = await db.user.findUnique({ where: { username: OWNER_USERNAME } });

  if (!owner) {
    const password = generatePassword();
    await db.user.create({
      data: {
        username: OWNER_USERNAME,
        passwordHash: await bcrypt.hash(password, BCRYPT_COST),
        role: 'owner',
      },
    });
    console.log('\nCuenta owner creada en la BD activa:');
    console.log('  username:   owner');
    console.log(`  contraseña: ${password}`);
    console.log('  Guárdala YA (gestor de contraseñas): no se volverá a mostrar.\n');
  } else if (owner.role !== 'owner') {
    await db.user.update({ where: { username: OWNER_USERNAME }, data: { role: 'owner' } });
    console.log('La cuenta owner ya existía con otro rol: ahora es owner. Contraseña sin cambios.');
  } else if (reset) {
    const password = generatePassword();
    await db.user.update({
      where: { username: OWNER_USERNAME },
      data: { passwordHash: await bcrypt.hash(password, BCRYPT_COST) },
    });
    console.log(`\nContraseña nueva para owner: ${password}`);
    console.log('  Guárdala YA: no se volverá a mostrar.\n');
  } else {
    console.log('La cuenta owner ya existe y es owner. Nada que hacer (--reset genera nueva contraseña).');
  }
} finally {
  await db.$disconnect();
}
