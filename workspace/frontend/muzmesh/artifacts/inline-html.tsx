'use client';

/**
 * Runs an HTML file inside the chat message, so a calculator or small tool an
 * agent made works where it was posted. Same isolation as the side panel:
 * `sandbox="allow-scripts"` without `allow-same-origin`, so the page gets an
 * opaque origin and can't read the session, cookies or call the API as you.
 */
import { useEffect, useRef, useState } from 'react';
import { workspaceApi } from '@/lib/api';
import { useT } from '@/lib/i18n';

const MAX_BYTES = 1_000_000;
const MIN_H = 120;
const MAX_H = 720;
// Tells the message how tall the page is. The page can only send a number.
const SIZER = `<script>(()=>{const b=document.body,s=()=>{const c=getComputedStyle(b);parent.postMessage({mzInlineHeight:Math.ceil(b.getBoundingClientRect().height+parseFloat(c.marginTop)+parseFloat(c.marginBottom))+2},'*')};addEventListener('load',s);if(b)new ResizeObserver(s).observe(b);})()</script>`;

export function InlineHtml({ fileId, version }: { fileId: string; version?: number | string }) {
  const t = useT();
  const frame = useRef<HTMLIFrameElement>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [height, setHeight] = useState(320);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    workspaceApi.fetchFile(fileId, controller.signal)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const text = await res.text();
        if (text.length > MAX_BYTES) throw new Error('too large');
        setHtml(text + SIZER);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [fileId, version]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // Only this frame, only a number.
      if (event.source !== frame.current?.contentWindow) return;
      const h = (event.data as { mzInlineHeight?: unknown })?.mzInlineHeight;
      if (typeof h === 'number' && Number.isFinite(h)) setHeight(Math.max(MIN_H, Math.min(MAX_H, h)));
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  if (failed) return null; // the card beside it still opens the file
  if (html === null) return <div className="h-24 w-full max-w-2xl animate-pulse rounded-lg border bg-muted/30" />;
  return (
    <iframe ref={frame} data-inline-html={fileId} title={t('artifact.html')} srcDoc={html} sandbox="allow-scripts allow-forms"
      referrerPolicy="no-referrer" loading="lazy" style={{ height }}
      className="w-full max-w-2xl resize-y rounded-lg border bg-white" />
  );
}
