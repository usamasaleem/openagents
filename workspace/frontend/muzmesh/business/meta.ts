import { Briefcase } from 'lucide-react';
import type { MuzmeshExtension } from '../registry';
import { lazyView } from '../lazy';

/** Nav entry only; the view's code loads when the page is first opened. */
export const businessExtension: MuzmeshExtension = {
  id: 'business',
  views: [{ id: 'business', label: { 'en-US': 'Business', 'zh-CN': '业务' }, icon: Briefcase, component: lazyView(() => import('./extension').then(m => m.BusinessView)) }],
};
