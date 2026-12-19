import { describe, expect, it } from 'vitest';
import { Info } from 'lucide-react';
import { createRegistry, isExtensionViewMode, localize, validateExtensions, viewModeFor, type MuzmeshExtension } from './registry';
import { muzmesh } from './index';

const Noop = () => null;
const view = (id: string) => ({ id, label: { 'en-US': id }, icon: Info, component: Noop });
const section = (slug: string) => ({
  slug, label: { 'en-US': slug }, icon: Info, component: Noop, group: 'personal' as const, access: 'member' as const,
});

describe('muzmesh registry', () => {
  it('namespaces extension view modes', () => {
    expect(viewModeFor('sales')).toBe('ext:sales');
    expect(isExtensionViewMode('ext:sales')).toBe(true);
    expect(isExtensionViewMode('threads')).toBe(false);
  });

  it('finds views and settings sections', () => {
    const reg = createRegistry([{ id: 'a', views: [view('sales')], settings: [section('sales-setup')] }]);
    expect(reg.findView('ext:sales')?.id).toBe('sales');
    expect(reg.findView('threads')).toBeUndefined();
    expect(reg.findSettings('sales-setup')?.slug).toBe('sales-setup');
  });

  it('rejects duplicates and core slug clashes', () => {
    expect(() => validateExtensions([{ id: 'a' }, { id: 'a' }])).toThrow(/duplicate/);
    expect(() => validateExtensions([{ id: 'a', views: [view('v')] }, { id: 'b', views: [view('v')] }])).toThrow(/view/);
    expect(() => validateExtensions([{ id: 'a', settings: [section('members')] }])).toThrow(/taken/);
    expect(() => validateExtensions([{ id: 'a', settings: [section('Bad Slug')] }])).toThrow(/invalid/);
  });

  it('falls back to en-US', () => {
    expect(localize({ 'en-US': 'Hi', 'zh-CN': '你好' }, 'zh-CN')).toBe('你好');
    expect(localize({ 'en-US': 'Hi' }, 'fr-FR')).toBe('Hi');
  });

  it('the live registry is valid and ships the about section', () => {
    const exts: MuzmeshExtension[] = [];
    expect(() => validateExtensions(exts)).not.toThrow();
    expect(muzmesh.findSettings('muzmesh-about')?.access).toBe('member');
  });
});
