import { Globe } from 'lucide-react';
import type { MuzmeshExtension } from '../registry';
import { lazyView } from '../lazy';

/** Nav entry only; the view's code loads when the page is first opened. */
export const websitesExtension: MuzmeshExtension = {
  id: 'websites',
  views: [{ id: 'websites', label: { 'en-US': 'Websites', 'zh-CN': '网站' }, icon: Globe, component: lazyView(() => import('./view').then(m => m.WebsitesView)) }],
};
