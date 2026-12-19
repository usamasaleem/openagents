import { Info } from 'lucide-react';
import type { MuzmeshExtension } from '../registry';
import { AboutBuildSettings } from './about-build-settings';

/** First extension: shows which Muzmesh build and extensions are running. */
export const aboutExtension: MuzmeshExtension = {
  id: 'about',
  settings: [{
    slug: 'muzmesh-about',
    label: { 'en-US': 'About this build', 'zh-CN': '关于此版本' },
    icon: Info,
    component: AboutBuildSettings,
    group: 'personal',
    access: 'member',
  }],
};
