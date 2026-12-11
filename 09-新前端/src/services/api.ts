import { Companion, ExtractedMemoryCandidate, MemoryCard, Message } from '../types/aistar';

export interface ChatResponsePayload {
  reply: string;
  usage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    estimatedRmb: number;
  };
  latencyMs: number;
  filteredPrivateCount: number;
}

export async function sendCompanionChat(params: {
  conversationType: 'dm' | 'group';
  conversationTitle: string;
  companion: Companion;
  memories: MemoryCard[];
  history: Message[];
  userMessage: string;
  senderName: string;
}): Promise<ChatResponsePayload> {
  const maxLengthMap = {
    concise: '非常简短，1-2 句话直击要点',
    balanced: '自然克制，2-4 句话像微信/Telegram 熟人聊天',
    detailed: '条理清晰，4-6 句话给出具体想法或建议',
  };

  // Client-side defense in depth: strip private memories before sending for group chats too
  const memoriesForPayload =
    params.conversationType === 'group'
      ? params.memories.filter((m) => m.privacy !== 'private')
      : params.memories;

  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      conversationType: params.conversationType,
      conversationTitle: params.conversationTitle,
      companion: {
        id: params.companion.id,
        name: params.companion.name,
        ownerName: params.companion.ownerName,
        status: params.companion.status,
        originCard: params.companion.originCard,
      },
      memories: memoriesForPayload.map((m) => ({
        category: m.category,
        content: m.content,
        privacy: m.privacy,
        createdAt: m.createdAt,
      })),
      history: params.history
        .filter((m) => !m.recalled && m.senderType !== 'system')
        .slice(-10)
        .map((m) => ({
          senderName: m.senderName,
          senderType: m.senderType,
          ownerName: m.ownerName,
          content: m.content,
        })),
      userMessage: params.userMessage,
      senderName: params.senderName,
      maxLengthHint: maxLengthMap[params.companion.quota.maxReplyStyle],
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `请求失败（HTTP ${res.status}）`);
  }
  return data as ChatResponsePayload;
}

export async function extractMemoriesFromText(
  rawText: string,
  sourceFormat: string
): Promise<ExtractedMemoryCandidate[]> {
  const res = await fetch('/api/memory/extract', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rawText, sourceFormat }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `提炼失败（HTTP ${res.status}）`);
  }

  const items = Array.isArray(data.items) ? data.items : [];
  return items.map((item: Omit<ExtractedMemoryCandidate, 'id' | 'selected'>, idx: number) => ({
    ...item,
    id: `cand-${Date.now()}-${idx}`,
    selected: true,
  }));
}

/**
 * Browser-only conversation parser (raw exported files NEVER leave the browser intact).
 * Supports OpenAI conversations.json, Claude/DeepSeek JSON arrays, and Markdown/Plain text.
 */
export function parseExportedFileLocally(fileName: string, content: string): {
  formatLabel: string;
  conversationCount: number;
  extractedText: string;
} {
  const trimmed = content.trim();
  if (fileName.toLowerCase().endsWith('.json') || trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      const snippets: string[] = [];

      for (const conv of list.slice(0, 12)) {
        // OpenAI conversations.json mapping structure
        if (conv && typeof conv === 'object' && conv.mapping && typeof conv.mapping === 'object') {
          const nodes = Object.values(conv.mapping) as Array<{
            message?: { author?: { role?: string }; content?: { parts?: unknown[] } };
          }>;
          for (const node of nodes) {
            const role = node?.message?.author?.role;
            const parts = node?.message?.content?.parts;
            if ((role === 'user' || role === 'assistant') && Array.isArray(parts)) {
              const line = parts
                .filter((p) => typeof p === 'string')
                .join(' ')
                .trim();
              if (line) {
                snippets.push(`${role === 'user' ? '用户' : '助手'}：${line.slice(0, 400)}`);
              }
            }
          }
        } else if (conv && Array.isArray(conv.chat_messages)) {
          // Claude export structure
          for (const msg of conv.chat_messages.slice(0, 30)) {
            if (msg?.text) {
              snippets.push(`${msg.sender === 'human' ? '用户' : '助手'}：${String(msg.text).slice(0, 400)}`);
            }
          }
        } else if (conv && Array.isArray(conv.messages)) {
          // Generic / DeepSeek messages array
          for (const msg of conv.messages.slice(0, 30)) {
            if (msg?.content) {
              snippets.push(`${msg.role === 'user' ? '用户' : '助手'}：${String(msg.content).slice(0, 400)}`);
            }
          }
        }
      }

      if (snippets.length > 0) {
        return {
          formatLabel: 'JSON 导出包（本地解析）',
          conversationCount: list.length,
          extractedText: snippets.slice(0, 40).join('\n'),
        };
      }
    } catch {
      // Fallback to raw text
    }
  }

  const lines = trimmed.split(/\n+/).filter((l) => l.trim().length > 0);
  return {
    formatLabel: fileName.toLowerCase().endsWith('.md') ? 'Markdown 文本' : '纯文本对话片段',
    conversationCount: Math.max(1, Math.ceil(lines.length / 6)),
    extractedText: trimmed.slice(0, 10000),
  };
}
