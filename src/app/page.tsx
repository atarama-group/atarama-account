// Atarama Account — ruta "/": SE RENDERIZA POR PETICIÓN (force-dynamic).
//
// Por qué no puede ser estática: el proxy (src/proxy.ts) estampa en cada
// respuesta una CSP con un nonce nuevo. Next solo inyecta ese nonce en SUS
// scripts cuando el HTML se genera dinámicamente; en una página prerenderizada
// el HTML cacheado no lleva nonce y 'strict-dynamic' bloquearía todos los
// scripts: la página pintaría el esqueleto y jamás hidrataría (el botón
// "Entrar" no aparecería nunca). Es el mismo motivo por el que /my-account es
// force-dynamic (su layout lo declara).
// La parte interactiva vive en HomeClient (componente cliente).
import { HomeClient } from '@/components/landing/home-client';

export const dynamic = 'force-dynamic';

export default function Home() {
  return <HomeClient />;
}
