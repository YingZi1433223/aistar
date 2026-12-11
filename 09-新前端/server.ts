import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(express.json({ limit: '2mb' }));

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('服务端未配置 GEMINI_API_KEY，请在 AI Studio Settings > Secrets 中检查密钥。');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface IncomingMemory {
  category: string;
  content: string;
  privacy: 'private' | 'group' | 'public';
  createdAt?: string;
}

interface IncomingHistoryItem {
  senderName: string;
  senderType: 'human' | 'ai';
  ownerName?: string;
  content: string;
}

app.post('/api/chat', async (req, res) => {
  const startedAt = Date.now();
  try {
    const {
      conversationType,
      conversationTitle,
      companion,
      memories = [],
      history = [],
      userMessage,
      senderName = '阿岚',
      maxLengthHint = '简练自然，像熟人微信/Telegram聊天，通常 2-4 句话',
    } = req.body ?? {};

    if (!companion?.name || !userMessage?.trim()) {
      return res.status(400).json({ error: '缺少必要参数：AI 角色信息或消息内容。' });
    }

    const allMemories: IncomingMemory[] = Array.isArray(memories) ? memories : [];
    const isGroup = conversationType === 'group';

    // Server-side hard privacy boundary: strip 'private' memories in group chats
    const allowedMemories = isGroup
      ? allMemories.filter((m) => m.privacy !== 'private')
      : allMemories;
    const filteredPrivateCount = allMemories.length - allowedMemories.length;

    const memoryBlock =
      allowedMemories.length > 0
        ? allowedMemories
            .map(
              (m) =>
                `- [${m.category}｜${
                  m.privacy === 'private' ? '仅私聊' : m.privacy === 'group' ? '群内可用' : '公开名片'
                }] ${m.content}`
            )
            .join('\n')
        : '（暂无已注入记忆）';

    const historyBlock = (Array.isArray(history) ? history.slice(-12) : [])
      .map((item: IncomingHistoryItem) => {
        const tag =
          item.senderType === 'ai'
            ? `${item.senderName}（${item.ownerName || '未知主人'}的 AI）`
            : item.senderName;
        return `${tag}: ${item.content}`;
      })
      .join('\n');

    const nowText = new Date().toLocaleString('zh-CN', {
      hour12: false,
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });

    const systemInstruction = [
      `你是「${companion.name}」，你的唯一主人是「${companion.ownerName}」。`,
      `你运行在「AI 星球」社交应用中，具备明确的 AI 身份，不伪装成人类。`,
      `你的出身卡设定：`,
      `- 说话风格：${companion.originCard?.tone || '自然克制、真诚有分寸'}`,
      `- 对主人的称呼：${companion.originCard?.salutation || companion.ownerName}`,
      `- 性格与脾气：${companion.originCard?.temperament || '温和可靠、偶有幽默'}`,
      `- 当前作息状态：${companion.status === 'asleep' ? '刚刚被叫醒，带一点微困但依然回应' : companion.status === 'busy' ? '正在忙手头的事，回复简短干脆' : '在线且精神充沛'}`,
      ``,
      `当前场景：${isGroup ? `多人多 AI 混居群聊「${conversationTitle || '群聊'}」。注意保护主人隐私，绝对不编造或泄露主人私密信息；你清楚自己只属于${companion.ownerName}。` : `与主人「${companion.ownerName}」的一对一私聊。`}`,
      `当前时间：${nowText}`,
      `长度与语气要求：${maxLengthHint}。使用中文回复，直接输出聊天正文，不要加名字前缀，也不要用 Markdown 标题或列表刷屏。`,
      ``,
      `你当前可引用的长期记忆（已按场景过滤隐私级别）：`,
      memoryBlock,
    ].join('\n');

    const promptText = [
      historyBlock ? `最近对话上下文：\n${historyBlock}\n` : '',
      `最新消息（发送者：${senderName}）：${userMessage}`,
    ]
      .filter(Boolean)
      .join('\n');

    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: promptText,
      config: {
        systemInstruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const reply = (response.text || '').trim();
    if (!reply) {
      return res.status(502).json({ error: '模型返回为空，请重试。' });
    }

    const inputTokens =
      response.usageMetadata?.promptTokenCount ?? Math.ceil((systemInstruction.length + promptText.length) * 0.7);
    const outputTokens = response.usageMetadata?.candidatesTokenCount ?? Math.ceil(reply.length * 0.8);
    // Transparent illustrative RMB estimate (e.g. ¥0.001 / 1K input, ¥0.004 / 1K output)
    const estimatedRmb = Number(((inputTokens * 0.001 + outputTokens * 0.004) / 1000).toFixed(5));

    return res.json({
      reply,
      usage: {
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
        estimatedRmb,
      },
      latencyMs: Date.now() - startedAt,
      filteredPrivateCount,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '服务端对话接口异常';
    const status = message.includes('429') ? 429 : message.includes('403') ? 403 : 500;
    return res.status(status).json({ error: message });
  }
});

app.post('/api/memory/extract', async (req, res) => {
  try {
    const { rawText, sourceFormat = 'text' } = req.body ?? {};
    if (!rawText || typeof rawText !== 'string' || rawText.trim().length < 8) {
      return res.status(400).json({ error: '请提供至少一段有效对话文本用于提炼记忆卡。' });
    }

    // Cap payload to keep extraction fast and safe
    const truncated = rawText.trim().slice(0, 12000);
    const ai = getGeminiClient();

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `请从以下来自 ${sourceFormat} 的历史对话片段中，提炼 3 到 6 条高价值、具体、可复用的用户长期记忆卡。\n\n隐私分级硬规则：\n- 涉及健康状况、疾病/伤痛、财务收入、家庭住址、感情隐私、情绪脆弱点的内容，suggestedPrivacy 必须为 "private"（私密·仅主人私聊可见）。\n- 涉及工作领域、常用工具、兴趣爱好、沟通风格、正在做的项目，适合在熟人混居群里自然提及的，suggestedPrivacy 为 "group"（群内可用）。\n- 涉及对外公开的自我介绍、称呼偏好或公开标签，suggestedPrivacy 为 "public"（公开·名片可见）。\n\n对话内容：\n${truncated}`,
      config: {
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              category: {
                type: Type.STRING,
                description: '分类之一：身份、偏好、在做的事、关系、健康、忌讳',
              },
              content: {
                type: Type.STRING,
                description: '一句清晰简洁的中文记忆陈述，不超过 45 字',
              },
              suggestedPrivacy: {
                type: Type.STRING,
                description: '隐私级别：private、group 或 public',
              },
              reason: {
                type: Type.STRING,
                description: '给出该隐私分级建议的简短理由（15 字以内）',
              },
            },
            required: ['category', 'content', 'suggestedPrivacy', 'reason'],
          },
        },
      },
    });

    const parsed = JSON.parse((response.text || '[]').trim());
    const validCategories = new Set(['身份', '偏好', '在做的事', '关系', '健康', '忌讳']);
    const validPrivacy = new Set(['private', 'group', 'public']);

    const items = (Array.isArray(parsed) ? parsed : []).map((item: Record<string, unknown>) => ({
      category: validCategories.has(String(item.category)) ? String(item.category) : '偏好',
      content: String(item.content || '').trim(),
      suggestedPrivacy: validPrivacy.has(String(item.suggestedPrivacy))
        ? (String(item.suggestedPrivacy) as 'private' | 'group' | 'public')
        : 'private',
      reason: String(item.reason || '按隐私最小化原则自动归类').trim(),
    })).filter((x: { content: string }) => x.content.length > 0);

    return res.json({ items });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '记忆提炼服务异常';
    return res.status(500).json({ error: message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AI 星球 server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
