import { Sun } from 'lucide-react';
import type { MuzmeshExtension } from '../registry';
import { lazyView } from '../lazy';

/** Today (experiment): the Friday post journey with example data. Opened from the sidebar's Today row. */
export const todayExtension: MuzmeshExtension = {
  id: 'today',
  views: [{ id: 'today', label: { 'en-US': 'Today', 'zh-CN': '今天' }, icon: Sun, component: lazyView(() => import('./view').then(m => m.TodayView)) }],
};
