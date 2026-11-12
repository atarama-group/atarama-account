// Atarama Account — avatar del usuario: la foto guardada en la BD (bytea,
// servida por /api/profile/photo) o las iniciales como respaldo. La versión
// (photoUpdatedAt) invalida la caché del <img> al cambiar la foto.
'use client';

interface AvatarProps {
  username: string;
  hasPhoto: boolean;
  photoVersion: string | null;
  /** md: barra lateral / filas; lg: tarjeta de identidad y modal de foto */
  size?: 'md' | 'lg';
  className?: string;
}

const SIZES: Record<'md' | 'lg', string> = {
  md: 'size-12 text-lg',
  lg: 'size-20 text-2xl',
};

export function Avatar({
  username,
  hasPhoto,
  photoVersion,
  size = 'md',
  className = '',
}: AvatarProps) {
  if (!hasPhoto) {
    // Sin foto: iniciales en un círculo (decorativo: el nombre va al lado).
    return (
      <div
        aria-hidden
        className={`flex shrink-0 select-none items-center justify-center rounded-full bg-emerald-100 font-bold text-emerald-700 ${SIZES[size]} ${className}`}
      >
        {username.slice(0, 2).toUpperCase()}
      </div>
    );
  }

  const version = photoVersion ? `?v=${encodeURIComponent(photoVersion)}` : '';
  return (
    <div className={`shrink-0 overflow-hidden rounded-full bg-muted ${SIZES[size]} ${className}`}>
      <img
        src={`/api/profile/photo${version}`}
        alt={`Foto de perfil de ${username}`}
        className="size-full object-cover"
      />
    </div>
  );
}
