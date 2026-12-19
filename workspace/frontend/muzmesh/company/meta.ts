import { Lightbulb } from 'lucide-react';
import type { MuzmeshExtension } from '../registry';
import { lazyView } from '../lazy';

/** Nav entry only; the view's code loads when the page is first opened. */
export const companyExtension: MuzmeshExtension = {
  id: 'company',
  views: [{ id: 'company', label: { 'en-US': 'Company brain', 'zh-CN': '公司大脑' }, icon: Lightbulb, component: lazyView(() => import('./view').then(m => m.CompanyView)) }],
};
