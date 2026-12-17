'use client';

import * as React from 'react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useT } from '@/lib/i18n';

export interface ShownResult { command: string; agent: string; message: string; data: unknown }

/** Destructive commands never run on one keypress: the person confirms first, and the server insists on it. */
export function SlashConfirmDialog({ pending, onCancel, onConfirm }: {
  pending: { agent: string; command: string; args: string } | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const t = useT();
  return (
    <AlertDialog open={!!pending} onOpenChange={(o) => { if (!o) onCancel(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('commands.confirmTitle', { command: pending?.command ?? '' })}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('commands.confirmBody', { command: pending?.command ?? '', agent: pending?.agent ?? '' })}
            {pending?.args ? <span className="mt-2 block font-mono text-xs">{pending.args}</span> : null}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('commands.cancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{t('commands.confirmRun')}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function pretty(data: unknown): string {
  if (typeof data === 'string') return data;
  try { return JSON.stringify(data, null, 2); } catch { return String(data); }
}

/** Commands such as /usage or /context return data; the toast carries the headline, this shows the rest. */
export function SlashResultDialog({ result, onClose }: { result: ShownResult | null; onClose: () => void }) {
  const t = useT();
  return (
    <Dialog open={!!result} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-mono">/{result?.command}</DialogTitle>
          <DialogDescription>{t('commands.resultFrom', { agent: result?.agent ?? '' })}</DialogDescription>
        </DialogHeader>
        <pre className="max-h-96 overflow-auto rounded-md bg-muted p-3 text-xs whitespace-pre-wrap">{result ? pretty(result.data) : ''}</pre>
      </DialogContent>
    </Dialog>
  );
}
