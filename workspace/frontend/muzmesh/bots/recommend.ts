import type { BotLike, JobIcon } from './jobs';

// Keep briefs on this device. Match words from the job profile plus common
// ways people ask for that role, with availability breaking close ties.
const skills: Record<JobIcon, RegExp> = {
  writer: /^(write|writing|draft|blog|posts?|copy|caption|newsletter|articles?|content|写|文案|文章|帖子)$/,
  sales: /^(outreach|sales|sell|outbound|email|prospects?|leads?|crm|pipeline|销售|客户|邮件)$/,
  scout: /^(find|source|research|scout|prospects?|leads?|competitors?|调研|寻找|研究)$/,
  designer: /^(design|logo|brand|visuals?|graphics?|images?|banner|figma|ui|ux|设计|图片|品牌)$/,
  builder: /^(build|develop|code|implement|sites?|websites?|web|landing|deploy|api|frontend|backend|开发|网站|代码)$/,
  marketer: /^(market|marketing|ads|campaigns?|seo|linkedin|social|推广|营销|广告)$/,
  support: /^(helpdesk|tickets?|support|客服|工单)$/,
  analyst: /^(data|analytics|metrics|analy[sz]e|reports?|dashboard|数据|分析|报告)$/,
  planner: /^(schedule|planning|plan|roadmap|calendar|计划|日程)$/,
  reviewer: /^(check|review|test|qa|bugs?|audit|proofread|测试|审核|检查)$/,
  assistant: /^(assist|summari[sz]e|summary|总结)$/,
};
const ignore = new Set('the and for our with your this from you that will can please need want who about into some help new'.split(' '));
function words(text: string) {
  return new Set(text.toLowerCase().match(/[a-z0-9]+|设计|图片|品牌|写|文案|文章|帖子|销售|客户|邮件|调研|寻找|研究|开发|网站|代码|推广|营销|广告|客服|工单|数据|分析|报告|计划|日程|测试|审核|检查|总结/g)
    ?.filter(w => !ignore.has(w) && (w.length >= 3 || /[^a-z]/.test(w) || ['qa', 'ux', 'ui'].includes(w))));
}

export function recommend<T extends BotLike>(task: string, team: T[], icon: (a: T) => JobIcon,
  department: (a: T) => string, ready: (a: T) => boolean) {
  const terms = words(task);
  return team.map(agent => {
    const profile = words([agent.agentName, agent.displayName, agent.role, agent.description, agent.purpose, department(agent)].join(' '));
    const role = icon(agent);
    const matches = [...terms].filter(term => profile.has(term) || skills[role].test(term) || (profile.has('scout') && skills.scout.test(term)));
    const score = matches.reduce((sum, term) => sum + (profile.has(term) ? 3 : 2), 0);
    return { agent, matches, score, ready: ready(agent) };
  }).filter(result => result.score > 0)
    .sort((a,b) => b.score - a.score || Number(b.ready) - Number(a.ready))
    .slice(0, 3);
}
