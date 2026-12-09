'use client';
import { useRef, useState } from 'react';
import { Button, Icon, IconButton, cn, toast } from '@/components/ui';
import { screenshotUrl, uploadScreenshot } from '@/lib/api';

const MAX_MB = 20;

/** Upload image files, returning storage paths. Errors are toasted per file. */
export async function uploadImages(files: File[]): Promise<string[]> {
  const out: string[] = [];
  for (const f of files) {
    if (!/^image\//.test(f.type)) continue;
    if (f.size > MAX_MB * 1024 * 1024) {
      toast({ title: `${f.name} is over ${MAX_MB} MB`, tone: 'bear' });
      continue;
    }
    try {
      out.push((await uploadScreenshot(f)).path);
    } catch (e) {
      toast({ title: 'Couldn’t save the screenshot', body: e instanceof Error ? e.message : undefined, tone: 'bear' });
    }
  }
  return out;
}

export function imageFiles(list: FileList | File[] | null | undefined): File[] {
  return [...(list ?? [])].filter((f) => /^image\//.test(f.type));
}

/** Editable screenshot strip for the trade form: thumbnails, attach, drop and paste (paste handled by the form). */
export function ScreenshotField({ paths, onChange, uploading, onFiles }: { paths: string[]; onChange: (p: string[]) => void; uploading: boolean; onFiles: (f: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => {
        if ([...e.dataTransfer.types].includes('Files')) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onFiles(imageFiles(e.dataTransfer.files));
      }}
      className={cn('flex flex-wrap items-center gap-2 rounded-ctl border border-dashed p-2 transition-colors duration-[var(--dur)]', over ? 'border-accent bg-accent-soft' : 'border-line')}
    >
      {paths.map((p, i) => (
        <figure key={p} className="group relative m-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={screenshotUrl(p)} alt={`Chart screenshot ${i + 1}`} className="block h-16 w-auto max-w-32 rounded-[3px] border border-line bg-raised object-cover" />
          <IconButton
            icon="x"
            size="sm"
            variant="secondary"
            label={`Remove screenshot ${i + 1}`}
            onClick={() => onChange(paths.filter((x) => x !== p))}
            className="absolute right-1 top-1 bg-panel"
          />
        </figure>
      ))}
      <Button size="sm" variant="ghost" icon="upload" loading={uploading} onClick={() => input.current?.click()}>
        Attach
      </Button>
      <span className="text-11 text-faint">or drop / paste an image</span>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          onFiles(imageFiles(e.target.files));
          e.target.value = '';
        }}
      />
    </div>
  );
}

/** Full-width screenshots for the detail drawer. Click opens the original. */
export function ScreenshotGallery({ paths }: { paths: string[] }) {
  if (!paths.length) return null;
  return (
    <div className="flex flex-col gap-2">
      {paths.map((p, i) => (
        <a key={p} href={screenshotUrl(p)} target="_blank" rel="noreferrer" className="group relative block overflow-hidden rounded-[3px] border border-line bg-raised">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={screenshotUrl(p)} alt={`Chart screenshot ${i + 1}`} loading="lazy" className="block h-auto w-full" />
          <span className="absolute right-1.5 top-1.5 hidden items-center gap-1 rounded-ctl bg-panel px-1.5 py-0.5 text-11 text-muted group-hover:inline-flex">
            <Icon name="external" size={12} /> Open
          </span>
        </a>
      ))}
    </div>
  );
}
