import { Handshake } from 'lucide-react';
import type { MuzmeshExtension } from '../registry';
import { lazyView } from '../lazy';

/** What we owe (experiment): tasks read as promises, from Concept A of the workspace exploration. */
export const promisesExtension: MuzmeshExtension = {
  id: 'promises',
  views: [{ id: 'promises', label: { 'en-US': 'What we owe', 'zh-CN': '我们的承诺' }, icon: Handshake, component: lazyView(() => import('./view').then(m => m.PromisesView)) }],
};
