import { MonitorPlay } from 'lucide-react';
import type { MuzmeshExtension } from '../registry';
import { lazyView } from '../lazy';

/** Studio Floor: the live wall of agent sessions. Code loads on first open. */
export const floorExtension: MuzmeshExtension = {
  id: 'floor',
  views: [{ id: 'floor', label: { 'en-US': 'Floor', 'zh-CN': '工作台' }, icon: MonitorPlay, component: lazyView(() => import('./view').then(m => m.FloorView)) }],
};
