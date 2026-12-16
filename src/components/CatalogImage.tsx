import { useState } from 'react';
import { ImageOff } from 'lucide-react';
import { cn } from '@/lib/utils';

export function CatalogImage({ src, alt, className, loading = 'lazy' }: {
  src?: string;
  alt: string;
  className?: string;
  loading?: 'lazy' | 'eager';
}) {
  const [failedSource, setFailedSource] = useState<string>();
  if (!src || failedSource === src) {
    return <span role="img" aria-label={alt ? alt + ', image unavailable' : 'Image unavailable'} className="grid h-full w-full place-items-center bg-muted text-muted-foreground"><ImageOff size={24} aria-hidden="true" /></span>;
  }
  return <img src={src} alt={alt} loading={loading} decoding="async" className={cn('h-full w-full object-cover', className)} onError={() => setFailedSource(src)} />;
}
