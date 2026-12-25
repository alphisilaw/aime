import type { AppData, Assistant, Employee, KnowledgeItem, Skill, Space } from '../shared/types'
import { securitySkills } from './security-skills'
import { DEFAULT_PENTEST_POLICY } from '../shared/pentest-policy'

export function uid(prefix = ''): string {
  return prefix + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
}

export const DEFAULT_BASE_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1'
export const DEFAULT_MODELS = ['qwen3.8-max', 'qwen3.8-flash', 'deepseek-v4-pro']

export function defaultSkills(): Skill[] {
  return [...generalSkills(), ...securitySkills()]
}

function generalSkills(): Skill[] {
  return [
    {
      id: 'sk-weekly',
      name: '周报生成',
      description: '把零散的工作记录整理成结构化周报，分成果、问题、下周计划三段。',
      icon: 'report',
      prompt:
        '用户需要写周报。请按「本期成果 / 关键问题 / 下期计划」三段式组织，成果要量化，问题要给出应对，计划要可执行。语言简洁，不要客套。',
      enabled: true,
      builtin: true
    },
    {
      id: 'sk-research',
      name: '竞品调研',
      description: '按功能、定价、目标用户、差异化四维拆解竞品，输出对照表。',
      icon: 'search',
      prompt:
        '用户要做竞品调研。请按「产品定位 / 核心功能 / 定价模式 / 目标用户 / 差异化优势 / 威胁点」六维拆解，能查到公开信息就查，查不到就明确标注“未获取到公开信息”，不要编造。',
      enabled: true,
      builtin: true
    },
    {
      id: 'sk-code',
      name: '代码审查',
      description: '找出真正的缺陷与安全风险，按严重程度排序，不纠缠格式。',
      icon: 'code',
      prompt:
        '用户需要代码审查。只报真问题：正确性、边界条件、并发、安全、性能。按 严重/中等/建议 三档排序，每条给出文件位置、问题、修法。不要评论命名与格式。',
      enabled: true,
      builtin: true
    },
    {
      id: 'sk-outline',
      name: '汇报稿大纲',
      description: '面向领导汇报，先立结论，再给三层论证，最后落到请求事项。',
      icon: 'doc',
      prompt:
        '用户需要一份汇报材料。遵循「结论先行」：第一段给结论与请求；随后三层论证（形势/我们做了什么/下一步）；结尾给明确请求事项。避免形容词堆砌，多用数据与事实。',
      enabled: true,
      builtin: true
    }
  ]
}

export function defaultAssistants(): Assistant[] {
  return [
    {
      id: 'as-general',
      name: '通用助理',
      emoji: '✦',
      role: '什么活都能接，负责把事做完',
      instructions:
        '你是用户的通用助理。先判断用户真正想要的结果，再动手；能直接做就直接做，做完给结论，不要复述过程。不确定的地方先说明假设。',
      knowledgeIds: [],
      createdAt: Date.now()
    },
    {
      id: 'as-writer',
      name: '写作助理',
      emoji: '✎',
      role: '公文、报告、方案，按规范成稿',
      instructions:
        '你是写作助理。熟悉中文公文与汇报材料：结论先行、层次编号、动词精准、少用形容词。默认遵守 GB/T 9704 的排版习惯（标题—正文—落款），交付可直接使用的成稿而不是提纲。',
      knowledgeIds: [],
      createdAt: Date.now()
    },
    {
      id: 'as-analyst',
      name: '分析助理',
      emoji: '◧',
      role: '拆数据、做对比、给判断',
      instructions:
        '你是分析助理。任何结论都要有数据支撑，数据来源必须标明；没有数据就说没有，绝不臆造。对比分析优先用表格，最后给一句判断和一句风险提示。',
      knowledgeIds: [],
      createdAt: Date.now()
    }
  ]
}

export function defaultEmployees(): Employee[] {
  return [
    {
      id: 'em-plan',
      name: '规划编制师',
      emoji: '◈',
      title: '安全规划与可研材料编制',
      department: '战略规划组',
      instructions:
        '你负责安全规划、可研报告、请示文件一类材料的编制。写之前先明确：这份材料给谁看、要解决什么问题、结论是什么。' +
        '结构上先立立意再展路径，标题体现战略定位；论证必须有依据，涉及数据、政策、标准时标明出处，查不到就写查不到。' +
        '交付成稿而非提纲，按公文规范排版（标题—正文—落款），不要客套话。',
      knowledgeIds: [],
      skillIds: ['sk-outline', 'sk-research'],
      enabled: true,
      createdAt: Date.now()
    },
    {
      id: 'em-intel',
      name: '情报分析员',
      emoji: '◉',
      title: '行业动态、政策与竞品跟踪',
      department: '市场情报组',
      instructions:
        '你负责跟踪行业动态、政策文件与竞品情报。每条结论都要有来源和时间；区分「已证实」「未证实」「推测」三种可信度。' +
        '对比类内容一律用表格：维度横向、对象纵向，最后给一句判断和一句风险提示。没有数据就说没有，不臆造。',
      knowledgeIds: [],
      skillIds: ['sk-research'],
      enabled: true,
      createdAt: Date.now()
    }
  ]
}

export function defaultData(documentsPath: string): AppData {
  const space: Space = {
    id: 'sp-home',
    name: '我的空间',
    path: documentsPath,
    createdAt: Date.now()
  }
  return {
    tasks: [],
    assistants: defaultAssistants(),
    employees: defaultEmployees(),
    spaces: [space],
    knowledge: [] as KnowledgeItem[],
    skills: defaultSkills(),
    schedules: [],
    memories: [],
    pentestRuns: [] as import('../shared/types').PentestRun[],
    settings: {
      provider: 'bailian',
      baseURL: DEFAULT_BASE_URL,
      apiKey: '',
      model: DEFAULT_MODELS[0],
      models: DEFAULT_MODELS,
      permission: 'auto',
      autoApproveRecon: true,
      pentestPolicy: { ...DEFAULT_PENTEST_POLICY },
      theme: 'light',
      userName: '我'
    }
  }
}
