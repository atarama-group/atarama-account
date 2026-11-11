// Atarama Account — traduce un user-agent a texto legible para el historial
// y las sesiones ("Chrome en Windows"). Función pura, compartida por el
// servidor (detalles de eventos) y el cliente (tarjeta de Sesiones).

export function describeUserAgent(ua: string): string {
  if (!ua) return 'Dispositivo desconocido';

  // Orden deliberado: Edge/Opera llevan Chrome en su UA y Safari/Chrome
  // comparten tokens — primero los más específicos.
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'Navegador';

  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad|iPod/.test(ua)
        ? 'iOS'
        : /Mac OS X/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : '';

  return os ? `${browser} en ${os}` : browser;
}
