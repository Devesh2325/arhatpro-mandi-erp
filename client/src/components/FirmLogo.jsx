import React, { useEffect, useState } from 'react';

// The agency's logo picture, or its emoji icon when there is no picture or the picture cannot be
// shown (e.g. a logo saved broken before the upload fix): never a broken-image box.
export default function FirmLogo({ src, icon, alt, className = 'w-full h-full object-contain p-1' }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [src]);

  if (src && !failed) {
    return <img src={src} alt={alt} className={className} onError={() => setFailed(true)} />;
  }
  return <span>{icon || '🍎'}</span>;
}
