import { useState } from 'react';
import { Check, ArrowRight, Monitor } from 'lucide-react';
import { useAistarStore } from '../../store/useAistarStore';

type BlueprintTab = 'refactor' | 'security' | 'validation';

const REFACTOR_MATRIX = [
  {
    layer: '前端代码组织',
    before: 'public/app.js 单文件 2,755 行原生 DOM 字符串拼接，状态散落全局',
    after: 'React 19 + TypeScript 领域拆分（类型 / Reducer 状态 / 通信适配器 / 独立视图）',
    impact: '杜绝窄屏 @ 选择器误触回退等状态竞争 Bug，支持组件级复用与类型安全',
  },
  {
    layer: '视觉与主题系统',
    before: '高饱和紫蓝渐变按钮 + 半透明边框多层嵌套 + 暗色横带色差断层',
    after: '保留 极夜/墨绿/日蚀/暖砂 4 暗色 + 新增晨雾亮色，60-30-10 三层微明度差',
    impact: '亮暗双模式对比度达标，200ms 内平滑过渡，静态信息零胶囊堆砌',
  },
  {
    layer: '数据持久化层',
    before: '单进程内存态 + app/data.json 整库落盘，双用户并发写易覆盖丢数据',
    after: '前端通过统一 Transport 适配层对接，后端建议平滑切换 PostgreSQL + 事务锁',
    impact: '支持多实例扩展、分页查询与消息/审计留存，无需改动前端界面逻辑',
  },
  {
    layer: '隐私边界执行',
    before: '依赖系统提示词口头约束 AI“不要泄露私密记忆”，存在提示词注入风险',
    after: '前端组装 + 服务端 /api/chat 双重物理过滤 private 记忆，并实时可视化对照',
    impact: '彻底守住“群聊绝不泄露主人健康/财务私密信息”的产品信任底线',
  },
];

const SECURITY_ITEMS = [
  {
    severity: '高优先',
    color: '#DC2626',
    title: '公开仓库文档信息脱敏',
    detail: '原仓库 .gitignore 已正确排除 secret.key 与 release.jks，但说明文档与源码仍暴露公网服务器 IP、默认总邀请码及签名口令，建议立即移入私有运维文档并轮换口令。',
  },
  {
    severity: '高优先',
    color: '#DC2626',
    title: '接入真实上游内容安全服务',
    detail: '原仓库 moderation.mjs 钩子已就位但词表为空且未接上游，对外放量前需接入阿里云内容安全或腾讯天御文本/图片判定接口，并开启审核留痕。',
  },
  {
    severity: '中优先',
    color: '#D97706',
    title: '清理仓库中的二进制构建产物',
    detail: '04-安卓/build/、04-安卓/out/ 与 07-分发/ 中直接提交了多版本 .apk、.zip 与 .class 文件，导致仓库体积膨胀；建议改由 GitHub Releases 分发 APK 并将构建目录加入 .gitignore。',
  },
  {
    severity: '中优先',
    color: '#D97706',
    title: '替换 data.json 为关系型数据库与独立主密钥管理',
    detail: '使用 PostgreSQL（users / companions / memories / messages / audit_logs）替代整库 JSON 写入；加密主密钥通过环境变量或 KMS 注入，并建立自动加密备份。',
  },
  {
    severity: '已落实',
    color: '#16A34A',
    title: '服务端代理推理与 AI 显式身份标识',
    detail: '本前端所有模型对话与记忆提炼均走服务端代理路由，不暴露明文 API 密钥；所有 AI 消息自带稳定归属与 AI 生成标记，符合深度合成标识要求。',
  },
];

const SCHEMA_TABLES = [
  {
    table: 'companions',
    columns: 'id, owner_user_id, name, status, origin_card_json, mention_perm, daily_limit',
    purpose: 'AI 所有权实体、出身卡与主人授权规则',
  },
  {
    table: 'memory_cards',
    columns: 'id, companion_id, category, content, privacy_tier(private|group|public), source',
    purpose: '三层分级长期记忆，群聊查询强制 WHERE privacy_tier != \'private\'',
  },
  {
    table: 'conversations & messages',
    columns: 'id, type(dm|group), max_members(50), sender_type, content, usage_tokens, edited_at',
    purpose: '1v1 与混居群消息分页存储，支持撤回/编辑与合规留存导出',
  },
  {
    table: 'quota_audit_logs',
    columns: 'id, companion_id, triggered_by_user_id, outcome, estimated_rmb, created_at',
    purpose: '计费隔离、越权拦截与内容审核审计追溯',
  },
];

export function ArchitectureBlueprintView({
  onOpenLauncher,
}: {
  onOpenLauncher?: () => void;
}) {
  const { state, dispatch } = useAistarStore();
  const [tab, setTab] = useState<BlueprintTab>('refactor');

  const completedCount = state.validationChecklist.filter((i) => i.completed).length;

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-[var(--surface-chat)] pb-14 md:pb-0">
      <header className="h-14 px-5 md:px-8 flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] bg-[var(--surface-list)] shrink-0">
        <div className="flex items-center gap-4 min-w-0">
          <h1 className="text-[15px] font-semibold text-[var(--text-primary)] whitespace-nowrap">
            aistar 架构重构与产品评估
          </h1>
          <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-chat)] border border-[var(--border-hairline)]">
            {[
              { id: 'refactor', label: '架构重构对照' },
              { id: 'security', label: '安全与仓库审计' },
              { id: 'validation', label: '冷启动验证清单' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as BlueprintTab)}
                className={`h-7 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  tab === item.id
                    ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="hidden sm:flex items-center gap-2 shrink-0">
          {onOpenLauncher && (
            <button
              type="button"
              onClick={onOpenLauncher}
              className="h-8 px-3 rounded-lg text-xs font-medium text-[var(--text-primary)] bg-[var(--surface-elevated)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Monitor className="w-3.5 h-3.5 text-[var(--accent)]" />
              下载新版 aistar.bat
            </button>
          )}
          <button
            type="button"
            onClick={() => dispatch({ type: 'SET_NAV', nav: 'chat' })}
            className="h-8 px-3 rounded-lg text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] inline-flex items-center gap-1 whitespace-nowrap"
          >
            返回聊天体验
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-5 md:px-8 py-6">
        <div className="max-w-5xl mx-auto space-y-8">
          {tab === 'refactor' && (
            <>
              <section className="space-y-4">
                <div className="space-y-1">
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    01. 原仓库（YingZi1433223/aistar）与本重构前端对比
                  </h2>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                    原版以零依赖单文件快速验证了产品闭环，但在功能扩张至 50+ 接口后，单文件维护成本与并发落盘风险已成为核心瓶颈。
                  </p>
                </div>

                <div className="overflow-x-auto border-t border-b border-[var(--border-hairline)]">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                        <th className="py-3 pr-4 font-medium w-32">演进维度</th>
                        <th className="py-3 px-4 font-medium">原版现状</th>
                        <th className="py-3 px-4 font-medium">重构升级方案</th>
                        <th className="py-3 pl-4 font-medium">直接收益</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-hairline)] text-[var(--text-secondary)]">
                      {REFACTOR_MATRIX.map((row) => (
                        <tr key={row.layer} className="align-top">
                          <td className="py-3.5 pr-4 font-semibold text-[var(--text-primary)] whitespace-nowrap">
                            {row.layer}
                          </td>
                          <td className="py-3.5 px-4 leading-relaxed">{row.before}</td>
                          <td className="py-3.5 px-4 text-[var(--text-primary)] leading-relaxed">
                            {row.after}
                          </td>
                          <td className="py-3.5 pl-4 leading-relaxed">{row.impact}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="space-y-4">
                <div className="space-y-1">
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    02. 后端迁移至 PostgreSQL 建议表结构
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    替换 <code className="font-mono-num">server.mjs</code> 中的内存态与 <code className="font-mono-num">data.json</code>，同时将原 2,293 行单文件拆分为 auth / chat / memory / quota / moderation 五个独立路由模块。
                  </p>
                </div>

                <div className="divide-y divide-[var(--border-hairline)] border-t border-b border-[var(--border-hairline)]">
                  {SCHEMA_TABLES.map((t) => (
                    <div
                      key={t.table}
                      className="py-3.5 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-4 items-baseline"
                    >
                      <div className="md:col-span-3 font-mono-num text-xs font-semibold text-[var(--accent)]">
                        {t.table}
                      </div>
                      <div className="md:col-span-5 font-mono-num text-[11px] text-[var(--text-secondary)]">
                        {t.columns}
                      </div>
                      <div className="md:col-span-4 text-xs text-[var(--text-muted)]">{t.purpose}</div>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}

          {tab === 'security' && (
            <section className="space-y-4">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  安全风险、隐私边界与仓库卫生整改清单
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  基于对公开仓库文件树、服务端源码与安卓壳代码的实际核查，按整改优先级排序。
                </p>
              </div>

              <div className="divide-y divide-[var(--border-hairline)] border-t border-b border-[var(--border-hairline)]">
                {SECURITY_ITEMS.map((item) => (
                  <div
                    key={item.title}
                    className="py-4 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-start"
                  >
                    <div className="md:col-span-2">
                      <span className="text-xs font-semibold" style={{ color: item.color }}>
                        {item.severity}
                      </span>
                    </div>
                    <div className="md:col-span-3 text-sm font-semibold text-[var(--text-primary)]">
                      {item.title}
                    </div>
                    <div className="md:col-span-7 text-xs text-[var(--text-secondary)] leading-relaxed">
                      {item.detail}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {tab === 'validation' && (
            <section className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[var(--border-hairline)]">
                <div className="space-y-1 max-w-2xl">
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    产品定位与冷启动用户验证判据
                  </h2>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                    项目当前最大的短板不是缺功能（朋友圈、画图、钱包、MCP 都已具备），而是<strong>外部真实用户访谈为 0</strong>。建议先冻结外围功能扩张，集中验证“有 Key + 记忆迁移 + 熟人小群混居”核心闭环。
                  </p>
                </div>
                <div className="text-right">
                  <div className="text-xs text-[var(--text-muted)]">验证进度</div>
                  <div className="text-xl font-bold font-mono-num text-[var(--text-primary)]">
                    {completedCount} / {state.validationChecklist.length}
                  </div>
                </div>
              </div>

              <div className="divide-y divide-[var(--border-hairline)] border-b border-[var(--border-hairline)]">
                {state.validationChecklist.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => dispatch({ type: 'TOGGLE_VALIDATION_ITEM', id: item.id })}
                    className="w-full py-4 flex items-start gap-3.5 text-left hover:bg-[var(--surface-list)]/40 transition-colors"
                  >
                    <span
                      className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                        item.completed
                          ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                          : 'border-[var(--border-strong)] text-transparent'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </span>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div
                        className={`text-sm font-medium ${
                          item.completed
                            ? 'line-through text-[var(--text-muted)]'
                            : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {item.title}
                      </div>
                      <div className="text-xs text-[var(--text-secondary)]">
                        通过判据：{item.criterion}
                      </div>
                    </div>
                    <span className="text-[11px] text-[var(--text-muted)] whitespace-nowrap shrink-0">
                      {item.stage === 'cold_start'
                        ? '冷启动'
                        : item.stage === 'retention'
                        ? '留存验证'
                        : '商业化前置'}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
