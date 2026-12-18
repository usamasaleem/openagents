'use client';

/**
 * Runs an HTML file inside the chat message, so a calculator or small tool an
 * agent made works where it was posted. Same isolation as the side panel:
 * `sandbox="allow-scripts"` without `allow-same-origin`, so the page gets an
 * opaque origin and can't read the session, cookies or call the API as you.
 *
 * Shown as one card: a slim header (name, reload, full screen, open in panel)
 * over the running page, so the file card isn't repeated underneath.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Maximize2, MessageSquareReply, Minimize2, PanelRight, RotateCw, Sparkles } from 'lucide-react';
import { buildRevisionPrompt } from '@/lib/brief';
import { prefillComposer } from '@/components/chat/composer-prefill';
import { workspaceApi } from '@/lib/api';
import { useT } from '@/lib/i18n';

const MAX_BYTES = 1_000_000;
const MIN_H = 120;
const MAX_H = 640;
// Tells the message how tall the page is. The page can only send a number.
const SIZER = `<script>(()=>{const b=document.body,s=()=>{const c=getComputedStyle(b);parent.postMessage({mzInlineHeight:Math.ceil(b.getBoundingClientRect().height+parseFloat(c.marginTop)+parseFloat(c.marginBottom))+2},'*')};addEventListener('load',s);if(b)new ResizeObserver(s).observe(b);})()</script>`;

const cleanName = (name: string) => name.split('/').at(-1)!.replace(/^\d{8}_\d{6}_/, '');

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className="grid size-7 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {children}
    </button>
  );
}

export function InlineHtml({ fileId, version, title, onOpen, revise, fallback = null }: {
  fileId: string;
  version?: number | string;
  title: string;
  onOpen: () => void;
  /** Shows "Ask for changes", which drafts a revision request to this agent. */
  revise?: { agentName?: string | null };
  /** Shown instead when the page can't be loaded (too big, missing). */
  fallback?: ReactNode;
}) {
  const t = useT();
  const frame = useRef<HTMLIFrameElement>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [height, setHeight] = useState(320);
  const [run, setRun] = useState(0);
  const [full, setFull] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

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

  // Full screen uses the browser's Fullscreen API on the card itself. The card
  // stays where it is in the page, so the iframe isn't reloaded (moving an
  // iframe reloads it and loses what was typed), and the chat's own transforms
  // and scroll clipping don't apply in the browser's top layer. Esc is native.
  useEffect(() => {
    const sync = () => setFull(document.fullscreenElement === cardRef.current && !!cardRef.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void cardRef.current?.requestFullscreen?.().catch(() => {});
  };

  if (failed) return <>{fallback}</>;

  const name = cleanName(title);
  const header = (
    <div className="flex items-center gap-2.5 py-1.5 pl-2 pr-1.5">
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-background text-muted-foreground shadow-[0_0_0_1px_var(--border)]">
        <Sparkles className="size-3.5" />
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-[13px] font-medium">{name}</span>
        <span className="block text-[11px] text-muted-foreground">{t('inlineHtml.kind')}</span>
      </span>
      {revise && <IconButton label={t('artifact.requestRevision')} onClick={() => prefillComposer(buildRevisionPrompt(revise.agentName ?? undefined, title))}><MessageSquareReply className="size-3.5" /></IconButton>}
      <IconButton label={t('inlineHtml.reload')} onClick={() => setRun(r => r + 1)}><RotateCw className="size-3.5" /></IconButton>
      <IconButton label={full ? t('inlineHtml.close') : t('inlineHtml.expand')} onClick={toggleFull}>
        {full ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
      </IconButton>
      <IconButton label={t('inlineHtml.open')} onClick={onOpen}><PanelRight className="size-3.5" /></IconButton>
    </div>
  );

  const body = html === null
    ? <div className="h-40 w-full animate-pulse rounded-[14px] bg-background/60" />
    : <iframe key={run} ref={frame} data-inline-html={fileId} title={name} srcDoc={html} sandbox="allow-scripts allow-forms"
        referrerPolicy="no-referrer" loading="lazy" style={full ? undefined : { height }}
        className={`block w-full rounded-[14px] bg-white shadow-[0_0_0_1px_var(--border),0_1px_2px_rgb(0_0_0/0.04)] ${full ? 'h-full' : 'resize-y'}`} />;

  return (
    <div ref={cardRef} data-inline-html-card={fileId}
      className={full
        ? 'flex h-full w-full flex-col bg-muted p-2'
        : 'w-full max-w-2xl rounded-[20px] border bg-muted/40 p-1.5 shadow-[0_1px_2px_rgb(0_0_0/0.04),0_8px_24px_-12px_rgb(0_0_0/0.12)]'}>
      {header}
      <div className={full ? 'min-h-0 flex-1' : ''}>{body}</div>
    </div>
  );
}
