import { FolderKanban } from 'lucide-react';
import type { MuzmeshExtension } from '../registry';
import { lazyView } from '../lazy';

/** Nav entry only; the view's code loads when the page is first opened. */
export const teamExtension: MuzmeshExtension = {
  id: 'team',
  views: [{ id: 'team', label: { 'en-US': 'Team board', 'zh-CN': '团队看板' }, icon: FolderKanban, component: lazyView(() => import('./extension').then(m => m.TeamView)) }],
};
