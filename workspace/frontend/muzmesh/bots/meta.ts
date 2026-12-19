import { UsersRound } from 'lucide-react';
import type { MuzmeshExtension } from '../registry';
import { lazyView } from '../lazy';

/** Departments: each department's team of bots. Opened from the sidebar's Departments. */
export const botsExtension: MuzmeshExtension = {
  id: 'bots',
  views: [{ id: 'departments', label: { 'en-US': 'Departments', 'zh-CN': '部门' }, icon: UsersRound, component: lazyView(() => import('./view').then(m => m.DepartmentsView)) }],
};
