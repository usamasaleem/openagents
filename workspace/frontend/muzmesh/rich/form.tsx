'use client';

import { useContext, useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useT } from '@/lib/i18n';
import { RichReplyContext } from './reply';
import type { Block, FormField } from './schema';

type FormBlock = Extract<Block, { type: 'form' }>;

export function RichForm({ block }: { block: FormBlock }) {
  const t = useT();
  const id = useId();
  const reply = useContext(RichReplyContext);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(block.fields.map((f) => [f.id, f.initial ?? ''])));
  const [error, setError] = useState('');
  const set = (field: string, value: string) => { setValues((now) => ({ ...now, [field]: value })); setError(''); };
  const answer = (field: FormField) => {
    const value = values[field.id] ?? '';
    if (field.kind === 'checkbox') return value === 'true' ? t('richReply.yes') : t('richReply.no');
    return value.trim();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const missing = block.fields.find((f) => f.required && (f.kind === 'checkbox' ? values[f.id] !== 'true' : !(values[f.id] ?? '').trim()));
    if (missing) return setError(t('richReply.required', { field: missing.label }));
    const lines = block.fields.filter((f) => answer(f)).map((f) => `- ${f.label}: ${answer(f)}`);
    reply?.(`${block.title ?? t('richReply.form')}\n${lines.join('\n')}`);
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
      {block.title && <div className="text-sm font-semibold">{block.title}</div>}
      {block.fields.map((field) => {
        const control = `${id}-${field.id}`;
        const shared = { id: control, required: field.required, placeholder: field.placeholder, value: values[field.id] ?? '' };
        return field.kind === 'checkbox' ? (
          <label key={field.id} className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={values[field.id] === 'true'} onChange={(e) => set(field.id, String(e.target.checked))} />
            {field.label}
          </label>
        ) : (
          <div key={field.id} className="flex flex-col gap-1">
            <label htmlFor={control} className="text-xs text-muted-foreground">{field.label}{field.required && ' *'}</label>
            {field.kind === 'textarea' ? <Textarea {...shared} rows={3} onChange={(e) => set(field.id, e.target.value)} />
              : field.kind === 'select' ? (
                <select {...shared} onChange={(e) => set(field.id, e.target.value)}
                  className="h-8 rounded-lg border border-input bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none">
                  <option value="">{t('richReply.choose')}</option>
                  {field.options.map((option, i) => <option key={i} value={option}>{option}</option>)}
                </select>
              ) : <Input {...shared} type={field.kind === 'number' ? 'number' : 'text'} onChange={(e) => set(field.id, e.target.value)} />}
          </div>
        );
      })}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={!reply}>{block.submit ?? t('richReply.addToReply')}</Button>
        <span className="text-xs text-muted-foreground">{reply ? t('richReply.draftNote') : t('richReply.threadOnly')}</span>
      </div>
    </form>
  );
}
