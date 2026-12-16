// Shrinks a picture the user picked (logo, etc.) in the browser before it is saved.
// A phone photo or a big PNG becomes a small WebP (PNG where WebP is not supported) of at most
// maxSize pixels on its longest side, so it is quick to load and fits what the server keeps.

const loadImage = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('IMAGE_UNREADABLE')); };
  img.src = url;
});

/**
 * @returns {Promise<string>} a data:image/... URL, at most maxChars long
 * Rejects with IMAGE_UNREADABLE (not a picture the browser can open) or IMAGE_TOO_LARGE.
 */
export async function shrinkImageToDataUrl(file, { maxSize = 320, maxChars = 150000 } = {}) {
  const img = await loadImage(file);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) throw new Error('IMAGE_UNREADABLE');

  let size = maxSize;
  for (let attempt = 0; attempt < 4; attempt++) {
    const scale = Math.min(1, size / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    // WebP keeps transparent backgrounds and is small; browsers without it give PNG
    for (const quality of [0.9, 0.75, 0.6]) {
      const dataUrl = canvas.toDataURL('image/webp', quality);
      if (dataUrl.length <= maxChars) return dataUrl;
      if (!dataUrl.startsWith('data:image/webp')) break; // PNG: quality does not apply
    }
    size = Math.round(size * 0.7);
  }
  throw new Error('IMAGE_TOO_LARGE');
}
