'use client';

/** Sends uncaught browser errors to the workspace's error list (admins read it in Settings > Operations). */
import { useEffect } from 'react';
import { makeReporter, reportError } from './api';

export function ErrorReporter() {
  useEffect(() => {
    const report = makeReporter(reportError);
    const onError = (e: ErrorEvent) => {
      if (!e.error && !e.message) return;
      report(e.error?.name || 'Error', e.error?.message || e.message, e.error?.stack);
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      const r = e.reason;
      if (r instanceof Error) report(r.name, r.message, r.stack);
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => { window.removeEventListener('error', onError); window.removeEventListener('unhandledrejection', onRejection); };
  }, []);
  return null;
}
