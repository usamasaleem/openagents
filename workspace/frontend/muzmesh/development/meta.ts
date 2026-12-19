import { GitBranch } from 'lucide-react';
import type { MuzmeshExtension } from '../registry';
import { lazyView } from '../lazy';

/** Nav entry only; the view's code loads when the page is first opened. */
export const developmentExtension: MuzmeshExtension = {
  id: 'development',
  views: [{ id: 'development', label: { 'en-US': 'Dev tools', 'zh-CN': '开发工具' }, icon: GitBranch, component: lazyView(() => import('./extension').then(m => m.Development)) }],
};
