import React, { useEffect, useState } from 'react';

// First letters of the firm's first two words ("Azad Fruit Company" -> "AF"); "M/s" and "&" are skipped.
export function firmInitials(name) {
  const words = String(name || '').replace(/^m\/s\.?\s*/i, '').split(/[\s&.,/-]+/).filter(w => /[\p{L}\p{N}]/u.test(w));
  const letters = words.slice(0, 2).map(w => Array.from(w)[0]).join('');
  return letters.toUpperCase();
}

// The agency's logo picture, or the firm's initials when there is no picture or the picture cannot be
// shown (e.g. a logo saved broken before the upload fix): never a broken-image box.
export default function FirmLogo({ src, name, alt, className = 'w-full h-full object-contain p-1' }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [src]);

  if (src && !failed) {
    return <img src={src} alt={alt} className={className} onError={() => setFailed(true)} />;
  }
  return <span className="font-bold leading-none" aria-hidden="true">{firmInitials(name)}</span>;
}
