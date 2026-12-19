import { Laptop } from 'lucide-react';
import type { MuzmeshExtension } from '../registry';
import { ExecutionComposerChip } from './composer-chip';
import { MyComputerSettings } from './my-computer';

/**
 * Personal-computer execution status. Server: app/muzmesh/execution (no tables). Work always runs on the
 * owner's own paired computer; when it is off the chip says so and nothing runs elsewhere.
 */
export const executionExtension: MuzmeshExtension = {
  id: 'execution',
  settings: [{ slug: 'my-computer', label: { 'en-US': 'My computer', 'zh-CN': '我的电脑' }, icon: Laptop,
    component: MyComputerSettings, group: 'personal', access: 'member' }],
  slots: { composer: ExecutionComposerChip },
};
