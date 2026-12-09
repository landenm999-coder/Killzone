/** Demo screenshots: stored as (down-scaled) data URLs in localStorage. */
const KEY = 'kz.demo.img.';

async function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(fr.error ?? new Error('Could not read file'));
    fr.readAsDataURL(file);
  });
}

/** Downscale large images to keep localStorage usage sane (max 1600px, JPEG 0.85). */
async function shrink(dataUrl: string, maxDim = 1600): Promise<string> {
  if (typeof document === 'undefined' || dataUrl.length < 400_000) return dataUrl;
  const img = new Image();
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('Not an image')); img.src = dataUrl; });
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

export async function demoUploadScreenshot(file: File): Promise<{ path: string; url: string }> {
  const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Math.random()).slice(2);
  const ext = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '');
  const path = `demo/${id}.${ext}`;
  const url = await shrink(await fileToDataUrl(file));
  try {
    localStorage.setItem(KEY + path, url);
  } catch {
    throw new Error('Demo storage is full. Delete some screenshots or connect Supabase.');
  }
  return { path, url };
}

export function demoScreenshotUrl(path: string): string {
  if (path.startsWith('data:') || path.startsWith('http') || path.startsWith('blob:')) return path;
  if (typeof localStorage === 'undefined') return '';
  return localStorage.getItem(KEY + path) ?? '';
}
