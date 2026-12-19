'use client';

import { useState, type ImgHTMLAttributes } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useT } from '@/lib/i18n';
import { AuthenticatedImage } from '@/components/files/authenticated-image';
import { shareOrigin } from '@/lib/share-origin';
import { isLocalPath, LocalFileNotice } from '@/muzmesh/artifacts/local-file'; // Muzmesh

const FILE_ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const bareFileId = new RegExp(`^${FILE_ID}$`, 'i');
const filePath = new RegExp(`^/v1/files/(${FILE_ID})/?$`, 'i');

/** Agents may embed an upload ID instead of its download URL. Only resolve
 * workspace references; never send viewer credentials to a Markdown URL. */
export function markdownImageFileId(src: string): string | undefined {
  if (bareFileId.test(src)) return src;
  const relative = src.match(filePath);
  if (relative) return relative[1];
  try {
    const origin = typeof window === 'undefined' ? shareOrigin() : window.location.origin;
    const url = new URL(src, origin);
    if (url.origin !== origin && url.origin !== shareOrigin()) return;
    return url.pathname.match(filePath)?.[1];
  } catch { return; }
}

export function MarkdownImage({ src, ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  const [open, setOpen] = useState(false);
  const t = useT();
  if (isLocalPath(src)) return <LocalFileNotice src={src} label={props.alt} />;
  const fileId = typeof src === 'string' ? markdownImageFileId(src) : undefined;
  const image = (imageProps: ImgHTMLAttributes<HTMLImageElement>) => fileId
    ? <AuthenticatedImage {...imageProps} fileId={fileId} />
    : <img {...imageProps} src={src} />;
  return <>
    {image({ ...props, role: 'button', tabIndex: 0, 'aria-label': t('common.openImage'),
      className: `${props.className || ''} cursor-zoom-in focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring`,
      onClick: event => { event.preventDefault(); event.stopPropagation(); setOpen(true); },
      onKeyDown: event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); setOpen(true); } },
    })}
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-[min(96vw,1200px)] bg-background p-3 sm:p-5">
        <DialogTitle className="sr-only">{props.alt || t('common.openImage')}</DialogTitle>
        {image({ alt: props.alt, className: 'max-h-[80vh] max-w-full w-auto h-auto object-contain mx-auto rounded-lg' })}
      </DialogContent>
    </Dialog>
  </>;
}
