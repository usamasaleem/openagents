import { Layers3 } from 'lucide-react';
import { lazyView } from '../lazy';
import type { MuzmeshExtension } from '../registry';

export const projectsExtension: MuzmeshExtension = {
  id: 'projects',
  views: [
    {
      id: 'projects',
      label: { 'en-US': 'Projects', 'zh-CN': '项目' },
      icon: Layers3,
      component: lazyView(() => import('./view').then((m) => m.ProjectView)),
    },
  ],
};
