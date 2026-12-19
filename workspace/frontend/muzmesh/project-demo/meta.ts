import { Layers3 } from 'lucide-react';
import { lazyView } from '../lazy';
import type { MuzmeshExtension } from '../registry';

export const projectDemo: MuzmeshExtension = {
  id: 'project-demo',
  views: [{
    id: 'project-demo',
    label: { 'en-US': 'Team project', 'zh-CN': '团队项目演示' },
    icon: Layers3,
    component: lazyView(() => import('./room').then(m => m.ProjectDemo)),
  }],
};
