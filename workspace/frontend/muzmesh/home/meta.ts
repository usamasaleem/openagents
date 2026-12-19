import { LayoutDashboard } from 'lucide-react';
import type { MuzmeshExtension } from '../registry';
import { lazyView } from '../lazy';

/** Nav entry only; the view's code loads when the page is first opened. */
export const homeExtension: MuzmeshExtension = {
  id: 'home',
  views: [{ id: 'home', label: { 'en-US': 'Today', 'zh-CN': '今天' }, icon: LayoutDashboard, component: lazyView(() => import('./extension').then(m => m.HomeView)) }],
};
