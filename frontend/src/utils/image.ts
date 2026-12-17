/**
 * Prepares a photo for upload without changing what it shows: a large phone photo is scaled down to at most
 * 1600 px on its longest side and re-saved as a high-quality JPEG, so it fits the 2 MB upload limit and loads
 * fast. No cropping, filters or colour changes. Small images, and formats the browser cannot read, are sent
 * unchanged (the server still checks type and size).
 */
const MAX_SIDE = 1600;
const LIMIT = 2 * 1024 * 1024;

export async function optimizeImage(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { return file; }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size <= LIMIT) { bitmap.close(); return file; }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) { bitmap.close(); return file; }
  // PNGs with transparency keep a white background, like a product shot on a plain backdrop.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const q of [0.9, 0.82, 0.72]) {
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", q));
    if (blob && blob.size <= LIMIT) return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  }
  return file;
}

/** FormData with one optimized image under "file". */
export async function imageForm(file: File): Promise<FormData> {
  const fd = new FormData();
  fd.append("file", await optimizeImage(file));
  return fd;
}
