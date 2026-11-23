export interface LlmMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  tool_calls?: any[]
  tool_call_id?: string
  name?: string
}

export interface ToolSchema {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

export interface StreamResult {
  content: string
  reasoning: string
  toolCalls: { id: string; name: string; arguments: string }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
}

interface StreamOptions {
  baseURL: string
  apiKey: string
  model: string
  messages: LlmMessage[]
  tools?: ToolSchema[]
  signal: AbortSignal
  onDelta?: (text: string) => void
  onReasoning?: (text: string) => void
}

function normalizeBase(baseURL: string): string {
  return (baseURL || '').trim().replace(/\/+$/, '')
}

/**
 * 调用 OpenAI 兼容的 /chat/completions 流式接口。
 * 逐块解析 SSE，文本与工具调用增量回调给上层。
 */
export async function streamChat(options: StreamOptions): Promise<StreamResult> {
  const { baseURL, apiKey, model, messages, tools, signal, onDelta, onReasoning } = options
  const url = normalizeBase(baseURL) + '/chat/completions'

  const body: Record<string, unknown> = {
    model,
    messages,
    stream: true,
    stream_options: { include_usage: true }
  }
  if (tools && tools.length > 0) {
    body.tools = tools
    body.tool_choice = 'auto'
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify(body),
    signal
  })

  if (!response.ok || !response.body) {
    const text = await response.text().catch(() => '')
    throw new Error(`模型接口返回 ${response.status}：${text.slice(0, 400) || response.statusText}`)
  }

  const result: StreamResult = { content: '', reasoning: '', toolCalls: [] }
  const callIndex = new Map<number, number>()

  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const rawLine of lines) {
      const line = rawLine.trim()
      if (!line.startsWith('data:')) continue
      const payload = line.slice(5).trim()
      if (!payload || payload === '[DONE]') continue

      let json: any
      try {
        json = JSON.parse(payload)
      } catch {
        continue
      }

      if (json.usage) result.usage = json.usage
      const choice = json.choices?.[0]
      if (!choice) continue
      const delta = choice.delta ?? {}

      if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
        result.reasoning += delta.reasoning_content
        onReasoning?.(delta.reasoning_content)
      }
      if (typeof delta.content === 'string' && delta.content) {
        result.content += delta.content
        onDelta?.(delta.content)
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const incoming of delta.tool_calls) {
          const index = typeof incoming.index === 'number' ? incoming.index : 0
          let target = callIndex.get(index)
          if (target === undefined) {
            result.toolCalls.push({
              id: incoming.id || `call_${index}_${Date.now()}`,
              name: incoming.function?.name ?? '',
              arguments: incoming.function?.arguments ?? ''
            })
            target = result.toolCalls.length - 1
            callIndex.set(index, target)
          } else {
            const slot = result.toolCalls[target]
            if (incoming.function?.name) slot.name = incoming.function.name
            if (incoming.function?.arguments) slot.arguments += incoming.function.arguments
          }
        }
      }
    }
  }

  return result
}
