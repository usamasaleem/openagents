import type { LocalizedText } from '../registry';

/** The extension's own strings (moved out of the upstream message files). */
export const MESSAGES = {
  field: { 'en-US': 'Reasoning effort', 'zh-CN': '推理强度' },
  default: { 'en-US': 'Default', 'zh-CN': '默认' },
  defaultModel: { 'en-US': 'Default model', 'zh-CN': '默认模型' },
  effective: { 'en-US': 'Next reply: {model} · {effort} effort', 'zh-CN': '下一次回复：{model} · 推理强度{effort}' },
  effectiveDefault: { 'en-US': 'Next reply: {model} · default effort', 'zh-CN': '下一次回复：{model} · 默认推理强度' },
  unsupported: { 'en-US': 'This model has no reasoning effort setting.', 'zh-CN': '该模型不支持设置推理强度。' },
  saved: { 'en-US': 'Reasoning effort updated', 'zh-CN': '推理强度已更新' },
  saveFailed: { 'en-US': 'Could not update reasoning effort', 'zh-CN': '无法更新推理强度' },
} satisfies Record<string, LocalizedText>;

export const LEVELS: Record<string, LocalizedText> = {
  minimal: { 'en-US': 'Minimal', 'zh-CN': '最低' },
  low: { 'en-US': 'Low', 'zh-CN': '低' },
  medium: { 'en-US': 'Medium', 'zh-CN': '中' },
  high: { 'en-US': 'High', 'zh-CN': '高' },
  xhigh: { 'en-US': 'Extra high', 'zh-CN': '超高' },
  max: { 'en-US': 'Max', 'zh-CN': '最高' },
  ultra: { 'en-US': 'Ultra', 'zh-CN': '极限' },
  persistent: { 'en-US': 'Persistent', 'zh-CN': '持续' },
};
