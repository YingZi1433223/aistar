import { useState } from 'react';

interface AvatarProps {
  src?: string;
  alt: string;
  fallbackText: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  isAi?: boolean;
  scaleCrop?: boolean;
  accentColor?: string;
}

const SIZE_MAP = {
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-16 h-16 text-lg',
};

export function Avatar({
  src,
  alt,
  fallbackText,
  size = 'md',
  isAi = false,
  scaleCrop = false,
  accentColor,
}: AvatarProps) {
  const [failed, setFailed] = useState(false);

  const shapeClass = isAi ? 'rounded-xl' : 'rounded-full';
  const showImage = Boolean(src) && !failed;

  return (
    <div
      className={`relative shrink-0 overflow-hidden select-none flex items-center justify-center font-display font-semibold border border-[var(--border-hairline)] ${SIZE_MAP[size]} ${shapeClass}`}
      style={{
        backgroundColor: showImage ? 'var(--surface-elevated)' : accentColor ? `${accentColor}22` : 'var(--surface-elevated)',
        color: accentColor || 'var(--text-primary)',
      }}
    >
      {showImage ? (
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`w-full h-full object-cover ${scaleCrop ? 'scale-[1.28]' : ''}`}
        />
      ) : (
        <span>{fallbackText.slice(0, 1)}</span>
      )}
    </div>
  );
}
