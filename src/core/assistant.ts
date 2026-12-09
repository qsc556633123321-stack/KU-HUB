const capabilityLabels = {
  conversation: '對話',
  context: '情境與知識',
  session: '帳號與工作階段',
  tools: '工具',
  permissions: '權限與確認',
  tasks: '任務',
  events: '事件',
} as const;

export type AssistantCapability = keyof typeof capabilityLabels;
export type AssistantCapabilityStatus = Readonly<{
  id: AssistantCapability;
  label: string;
  status: 'unavailable';
}>;

export type AssistantIntegration = Readonly<{
  status: 'not-configured';
  mode: 'contract-only';
  capabilities: readonly AssistantCapabilityStatus[];
  message: string;
}>;

type JsonValue = null | string | number | boolean | readonly JsonValue[] | {
  readonly [key: string]: JsonValue;
};

export type AssistantSession = Readonly<{
  id: string;
  actorId: string;
  expiresAt: string;
}>;

export type AssistantScope =
  | Readonly<{ kind: 'public-catalog' }>
  | Readonly<{ kind: 'personal'; actorId: string }>
  | Readonly<{ kind: 'guild'; guildId: string }>;

export type AssistantContext = Readonly<{
  sessionId: string;
  scope: AssistantScope;
  requestId: string;
}>;

type AssistantAction = 'read-context' | 'send-message' | 'request-tool' | 'read-task' | 'read-events';

export type AssistantPermission = Readonly<{
  action: AssistantAction;
  scope: AssistantScope;
  decision: 'denied' | 'confirmation-required' | 'allowed';
}>;

export type AssistantToolRequest = Readonly<{
  toolId: string;
  parameters: Readonly<Record<string, JsonValue>>;
  idempotencyKey: string;
}>;

export type AssistantTask = Readonly<{
  id: string;
  status: 'pending' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  updatedAt: string;
}>;

export type AssistantEvent = Readonly<{
  id: string;
  type: 'task.updated' | 'confirmation.required' | 'conversation.updated';
  occurredAt: string;
  resourceId: string;
}>;

export type AssistantRequest =
  | Readonly<{ kind: 'read-session'; sessionId: string }>
  | Readonly<{ kind: 'read-context'; context: AssistantContext }>
  | Readonly<{ kind: 'check-permission'; context: AssistantContext; action: AssistantAction }>
  | Readonly<{ kind: 'send-message'; context: AssistantContext; conversationId?: string; text: string }>
  | Readonly<{ kind: 'request-tool'; context: AssistantContext; tool: AssistantToolRequest }>
  | Readonly<{ kind: 'read-task'; context: AssistantContext; taskId: string }>
  | Readonly<{ kind: 'read-events'; context: AssistantContext; cursor?: string }>;

export type AssistantUnavailable = Readonly<{
  ok: false;
  code: 'assistant-not-configured';
}>;

type AssistantOutput = {
  'read-session': AssistantSession;
  'read-context': AssistantContext;
  'check-permission': AssistantPermission;
  'send-message': Readonly<{ conversationId: string; taskId: string }>;
  'request-tool': AssistantTask;
  'read-task': AssistantTask;
  'read-events': Readonly<{ events: readonly AssistantEvent[]; nextCursor?: string }>;
};

export type AssistantResult<Request extends AssistantRequest> =
  | Readonly<{ ok: true; data: AssistantOutput[Request['kind']] }>
  | AssistantUnavailable
  | Readonly<{ ok: false; code: 'invalid-request' | 'permission-denied' | 'confirmation-required' | 'service-unavailable' }>;

export interface AssistantTransport {
  request<Request extends AssistantRequest>(request: Request): Promise<AssistantResult<Request>>;
}

const capabilityIds = Object.keys(capabilityLabels) as AssistantCapability[];

export const assistantAdapter: AssistantTransport & { getIntegration(): AssistantIntegration } = {
  getIntegration(): AssistantIntegration {
    return {
      status: 'not-configured',
      mode: 'contract-only',
      capabilities: capabilityIds.map((id) => ({
        id,
        label: capabilityLabels[id],
        status: 'unavailable',
      })),
      message: 'Kuro AI 尚未接入 KU HUB。目前可瀏覽公開平台內容，助理功能尚未開放。',
    };
  },
  async request(): Promise<AssistantUnavailable> {
    return { ok: false, code: 'assistant-not-configured' };
  },
};

export function getAssistantIntegration(): AssistantIntegration {
  return assistantAdapter.getIntegration();
}
