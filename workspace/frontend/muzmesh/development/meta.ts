import { GitBranch } from 'lucide-react';
import type { MuzmeshExtension } from '../registry';
import { lazyView } from '../lazy';

/** Nav entry only; the view's code loads when the page is first opened. */
export const developmentExtension: MuzmeshExtension = {
  id: 'development',
  views: [{ id: 'development', label: { 'en-US': 'Development', 'zh-CN': '开发' }, icon: GitBranch, component: lazyView(() => import('./extension').then(m => m.Development)) }],
};
