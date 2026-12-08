/**
 * Compresses an uploaded image File cleanly on canvas to stay well under
 * server base64 limits (~220 KB) while keeping receipts and trip photos crisp.
 */
export async function compressImageToDataUrl(
  file: File,
  maxBytes = 240_000,
  maxDim = 1280,
): Promise<string> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('Could not read file'));
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });

  if (rawUrl.length <= maxBytes) {
    return rawUrl;
  }

  return new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas compression unsupported in this browser'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);

      for (const quality of [0.82, 0.68, 0.54, 0.4]) {
        const compressed = canvas.toDataURL('image/jpeg', quality);
        if (compressed.length <= maxBytes) {
          resolve(compressed);
          return;
        }
      }
      reject(new Error('Image is still too large after compression — please pick a smaller photo.'));
    };
    img.onerror = () => reject(new Error('Invalid image file'));
    img.src = rawUrl;
  });
}
