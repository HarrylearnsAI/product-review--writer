import { useEffect, useState } from 'react';
import { ShoppingBagIcon } from './Icons';

interface ThumbProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
  size?: number;
}

/**
 * Product thumbnail with a graceful placeholder. Scraped image hosts are
 * fetched by the browser directly, so a broken/blocked URL must never break layout.
 */
export function Thumb({ src, alt, className = 'h-thumb', size = 20 }: ThumbProps) {
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [src]);

  if (!src || broken) {
    return (
      <span className={className} aria-hidden="true">
        <ShoppingBagIcon size={size} />
      </span>
    );
  }

  return (
    <span className={className}>
      <img
        src={src}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
      />
    </span>
  );
}
