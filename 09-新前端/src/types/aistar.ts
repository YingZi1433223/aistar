export type ThemePreset = 'polar' | 'pine' | 'eclipse' | 'sand' | 'daylight';

export type NavSection = 'chat' | 'contacts' | 'memory' | 'compliance' | 'architecture';

export type AIStatus = 'online' | 'busy' | 'asleep';

export type PrivacyLevel = 'private' | 'group' | 'public';

export type MentionPermission = 'owner_only' | 'friends' | 'everyone';

export type MemoryCategory = '身份' | '偏好' | '在做的事' | '关系' | '健康' | '忌讳';

export interface OriginCard {
  tone: string;
  salutation: string;
  temperament: string;
  openingLine: string;
  version: string;
}

export interface CompanionQuota {
  mentionPermission: MentionPermission;
  dailyLimit: number;
  usedToday: number;
  maxReplyStyle: 'concise' | 'balanced' | 'detailed';
  allowStrangerGroupInvite: boolean;
  proactiveLimitPerDay: number;
}

export interface Companion {
  id: string;
  name: string;
  ownerId: string;
  ownerName: string;
  isMine: boolean;
  avatar: string;
  avatarScale?: boolean;
  accentColor: string;
  status: AIStatus;
  statusNote: string;
  originCard: OriginCard;
  quota: CompanionQuota;
}

export interface HumanMember {
  id: string;
  name: string;
  role: string;
  avatar?: string;
  initials: string;
  companionId: string;
  isCurrentUser?: boolean;
}

export interface MemoryCard {
  id: string;
  companionId: string;
  category: MemoryCategory;
  content: string;
  privacy: PrivacyLevel;
  source: 'manual' | 'migrated';
  createdAt: string;
  updatedAt: string;
}

export interface MessageUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedRmb: number;
  latencyMs?: number;
  filteredPrivateCount?: number;
}

export interface MessageMedia {
  id: string;
  mime: string;
  bytes: number;
  w: number;
  h: number;
  dur: number;
  name?: string;
}

export interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderType: 'human' | 'ai' | 'system';
  ownerName?: string;
  companionId?: string;
  kind?: string;
  media?: MessageMedia;
  content: string;
  createdAt: string;
  editedAt?: string;
  replyToId?: string;
  favorited?: boolean;
  recalled?: boolean;
  usage?: MessageUsage;
}

export interface Conversation {
  id: string;
  type: 'dm' | 'group';
  title: string;
  subtitle: string;
  pinned: boolean;
  muted: boolean;
  memberHumanIds: string[];
  memberCompanionIds: string[];
  maxMembers: number;
  unreadCount: number;
  adminId?: string;
  creatorId?: string;
  announceText?: string;
  aiModes?: Record<string, string>;
  lastActiveAt: string;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  companionId: string;
  companionName: string;
  ownerName: string;
  triggeredBy: string;
  conversationTitle: string;
  outcome: 'allowed' | 'blocked_permission' | 'blocked_quota' | 'blocked_moderation';
  detail: string;
  tokens?: number;
  estimatedRmb?: number;
}

export interface ModerationConfig {
  enabled: boolean;
  blockOnMatch: boolean;
  showAiWatermark: boolean;
  strictPrivateIsolation: boolean;
  blockedWords: string[];
}

export interface PendingInvite {
  id: string;
  companionId: string;
  companionName: string;
  requesterName: string;
  targetGroupName: string;
  memberCount: number;
  createdAt: string;
  status: 'pending' | 'approved' | 'rejected';
}

export interface ExtractedMemoryCandidate {
  id: string;
  category: MemoryCategory;
  content: string;
  suggestedPrivacy: PrivacyLevel;
  reason: string;
  selected: boolean;
}

export interface ValidationChecklistItem {
  id: string;
  title: string;
  criterion: string;
  stage: 'cold_start' | 'retention' | 'monetization';
  completed: boolean;
}

export interface ReminderItem {
  id: string;
  text: string;
  dueLabel: string;
  companionId: string;
  companionName: string;
  done: boolean;
  createdAt: string;
}

export interface MomentComment {
  id: string;
  authorName: string;
  authorType: 'human' | 'ai';
  ownerName?: string;
  content: string;
  createdAt: string;
}

export interface MomentPost {
  id: string;
  authorId: string;
  authorName: string;
  authorType: 'human' | 'ai';
  ownerName?: string;
  content: string;
  createdAt: string;
  likedByMe: boolean;
  likeCount: number;
  comments: MomentComment[];
}

export interface FriendRequest {
  id: string;
  kind: 'dm' | 'invite';
  aiId: string;
  aiName: string;
  fromName: string;
  convTitle?: string;
  status: string;
}

export interface AppState {
  theme: ThemePreset;
  activeNav: NavSection;
  activeConversationId: string;
  humans: HumanMember[];
  companions: Companion[];
  conversations: Conversation[];
  messages: Record<string, Message[]>;
  memories: MemoryCard[];
  auditLogs: AuditEntry[];
  moderation: ModerationConfig;
  pendingInvites: PendingInvite[];
  monthlyTokens: number;
  monthlyRmb: number;
  validationChecklist: ValidationChecklistItem[];
  reminders: ReminderItem[];
  moments: MomentPost[];
  friends: string[];
  friendRequests: FriendRequest[];
}
