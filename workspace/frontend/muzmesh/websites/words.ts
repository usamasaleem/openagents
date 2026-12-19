/** The Websites page's own words, kept here so the page stays one self-contained extension. */
const en = {
  titleSetup: 'Our websites.', titlePayoff: 'What is live, what is being tested.',
  sub: 'Every site the team looks after: the live address, the test version to check before customers see it, who owns it and what changed lately.',
  add: 'Add website', addFirst: 'Add your first website', loading: 'Loading websites…',
  loadFailed: 'Could not load the websites. Try again in a moment.',
  off: 'Websites are not switched on for this server yet.',
  empty: 'No websites yet. Add one to see whether it is up, its test version and its latest changes.',
  live: 'Live', test: 'Test version', noTest: 'None yet',
  up: 'Up', down: 'Not answering', checking: 'Checking…', unknown: 'Unknown',
  lookedAfter: 'Looked after by', nobody: 'No one yet', ask: 'Ask for a change',
  recent: 'Recent changes', noRepo: 'Add the code repository to see recent changes.',
  privateRepo: 'This repository is private. The server needs read access to show its changes.',
  changesFailed: 'Could not read the changes right now.', noChanges: 'No changes yet.',
  refresh: 'Check again', edit: 'Edit', remove: 'Remove',
  removeConfirm: (name: string) => `Remove ${name} from the workspace? The website itself is not touched.`,
  addTitle: 'Add a website', editTitle: 'Edit website',
  fName: 'Name', hName: 'What the team calls it.',
  fLive: 'Live address', hLive: 'The address customers visit.',
  fTest: 'Test version (optional)', hTest: 'A preview address to check changes before they go live.',
  fRepo: 'Code repository (optional)', hRepo: 'From GitHub, like owner/name. Shows recent changes.',
  fOwner: 'Owner', hOwner: 'The agent who looks after this site.',
  fNotes: 'Notes (optional)', hNotes: 'Anything the team should know.',
  save: 'Save', saving: 'Saving…', cancel: 'Cancel', saveFailed: 'Could not save. Check the fields and try again.',
};

export type Words = typeof en;

const zh: Words = {
  titleSetup: '我们的网站。', titlePayoff: '哪些已上线，哪些在测试。',
  sub: '团队负责的每个网站：正式地址、上线前检查用的测试版本、负责人和最近的改动。',
  add: '添加网站', addFirst: '添加第一个网站', loading: '正在加载网站…',
  loadFailed: '无法加载网站，请稍后再试。',
  off: '此服务器尚未启用网站功能。',
  empty: '还没有网站。添加一个即可查看它是否在线、测试版本和最近的改动。',
  live: '正式版', test: '测试版本', noTest: '暂无',
  up: '在线', down: '无响应', checking: '检查中…', unknown: '未知',
  lookedAfter: '负责人', nobody: '暂无', ask: '请求修改',
  recent: '最近的改动', noRepo: '添加代码仓库即可查看最近的改动。',
  privateRepo: '这是私有仓库，服务器需要读取权限才能显示改动。',
  changesFailed: '暂时无法读取改动。', noChanges: '暂无改动。',
  refresh: '重新检查', edit: '编辑', remove: '移除',
  removeConfirm: (name: string) => `从工作区移除 ${name}？网站本身不受影响。`,
  addTitle: '添加网站', editTitle: '编辑网站',
  fName: '名称', hName: '团队对它的称呼。',
  fLive: '正式地址', hLive: '客户访问的地址。',
  fTest: '测试版本（可选）', hTest: '上线前检查改动的预览地址。',
  fRepo: '代码仓库（可选）', hRepo: 'GitHub 上的 owner/name，用于显示最近的改动。',
  fOwner: '负责人', hOwner: '负责这个网站的智能体。',
  fNotes: '备注（可选）', hNotes: '团队需要知道的事。',
  save: '保存', saving: '保存中…', cancel: '取消', saveFailed: '无法保存，请检查后重试。',
};

export const words = (locale: string): Words => (locale.startsWith('zh') ? zh : en);
