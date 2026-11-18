import type { NextConfig } from "next";

// Cabeceras HTTP de seguridad para TODAS las respuestas.
const securityHeaders = [
  // Prohibido embeber la app en iframes ajenos (anti clickjacking)
  { key: "X-Frame-Options", value: "DENY" },
  // El navegador no adivina tipos MIME (anti XSS por upload)
  { key: "X-Content-Type-Options", value: "nosniff" },
  // No enviar la URL completa al saltar a otros sitios
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Sin cámara, micrófono ni geolocalización
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  // Forzar HTTPS durante 2 años una vez visto el primer comercio seguro
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  // CSP base (auditoría profunda pre-cierre 1.0.0): sin script-src porque
  // Next.js exige inline/eval para hidratar — meterlo sin nonce rompe el
  // panel. Lo que SÍ se puede poner sin riesgo y protege de verdad:
  //  · frame-ancestors 'none': nadie embebe la app (refuerza X-Frame-Options)
  //  · object-src 'none': sin <object>/<embed> (vetor clásico de plugin XSS)
  //  · base-uri 'self': un XSS no puede re-basear URLs relativas
  //  · form-action 'self': los formularios solo envían a nuestro dominio
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
  },
];

const nextConfig: NextConfig = {
  output: "standalone",
  // Nodemailer (SMTP genérico en lib/email/send.ts) es CJS con requires
  // dinámicos: dejarlo fuera del bundle evita que el empaquetado lo rompa.
  serverExternalPackages: ["nodemailer"],
  // Garantiza que el motor de Prisma (binario nativo) acompañe a las funciones
  // serverless al empaquetar (Vercel / standalone). Sin esto, en frío podría
  // faltar `libquery_engine-*.so.node` aunque el build compile.
  outputFileTracingIncludes: {
    "/api": ["./node_modules/.prisma/client/**", "./node_modules/@prisma/client/**"],
    "/api/**": ["./node_modules/.prisma/client/**", "./node_modules/@prisma/client/**"],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // Un error de tipos NO llega a producción: el build falla como debe.
  reactStrictMode: true,
  // El panel vive en /panel desde el día uno del nuevo árbol de rutas
  // (/panel, /panel/user/:opcion y /panel/admin/:opcion). Las rutas antiguas
  // /my-account/* redirigen para que ningún enlace guardado se rompa.
  async redirects() {
    return [
      { source: "/my-account", destination: "/panel", permanent: false },
      { source: "/my-account/seguridad", destination: "/panel/user/seguridad", permanent: false },
      { source: "/my-account/historial", destination: "/panel/user/historial", permanent: false },
      {
        source: "/my-account/admin/usuarios",
        destination: "/panel/admin/usuarios",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
