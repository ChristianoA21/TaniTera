import {
  AgentAuditLog,
  AuthUser,
  CashflowEntry,
  ChatMessage,
  CommodityMarketSummary,
  CommodityType,
  FuelConfig,
  FuelSourceMode,
  KpiMetrics,
  PertaminaPriceEntry,
  PertaminaProduct,
  PublicDatabaseState,
  QualityGrade,
  TelegramLink,
  Transaction,
} from '../domain/types';
import { MonthlyCashflowSummary } from '../domain/finance';

let authToken: string | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra || {}) };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  return headers;
}

export interface StateEnvelope {
  state: PublicDatabaseState;
  kpis: KpiMetrics;
}

export interface AuthEnvelope extends StateEnvelope {
  token?: string;
  user: AuthUser;
}

export interface AgentRunResult extends StateEnvelope {
  auditLog: AgentAuditLog;
  transaction: Transaction | null;
  quotaExceeded?: boolean;
}

export interface DecisionResult extends StateEnvelope {
  transaction?: Transaction;
  autoRematch?: {
    attempted: boolean;
    newTransactionId?: string;
    message?: string;
    quotaExceeded?: boolean;
  };
}

export interface CollectorPriceComparison {
  commodity: CommodityType;
  currentLowestPricePerKg: number;
  currentAveragePricePerKg: number;
  historicalAvgPricePerKg: number | null;
  historicalMinPricePerKg: number | null;
  isLowestEver: boolean;
  diffPercentVsHistory: number | null;
  recommendation: string;
}

export interface TelegramTransportStatus {
  configured: boolean;
  mode: 'simulation' | 'polling' | 'webhook';
  pollingActive: boolean;
  webhookUrl: string | null;
  suggestedWebhookUrl: string | null;
  lastPollAt: string | null;
  lastError: string | null;
  processedUpdates: number;
}

export interface ChatStateEnvelope {
  messages: ChatMessage[];
  cashflowEntries: CashflowEntry[];
  monthlySummary: MonthlyCashflowSummary;
  marketSummaries: CommodityMarketSummary[];
  priceComparisons: CollectorPriceComparison[];
  telegramLink: TelegramLink;
  telegramBotConfigured: boolean;
  telegramStatus: TelegramTransportStatus;
}

export interface ChatMessageResponse {
  userMessage: ChatMessage;
  assistantMessage: ChatMessage;
  recordedEntry?: CashflowEntry | null;
  messages: ChatMessage[];
  cashflowEntries: CashflowEntry[];
  monthlySummary: MonthlyCashflowSummary;
  telegramLink?: TelegramLink;
  quotaExceeded?: boolean;
}

export interface FuelUpdatePayload {
  fuelType: string;
  pertaminaProduct: PertaminaProduct;
  sourceMode: FuelSourceMode;
  pricePerLiterIdr: number;
  consumptionKmPerLiter: number;
  vehicleClass: string;
}

async function handleResponse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (res.status === 429 || data?.quotaExceeded) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
  if (!res.ok) {
    const err = new Error(data?.error || `Permintaan gagal (${res.status})`) as Error & {
      status?: number;
      details?: Record<string, string>;
      pendingReviewTransactionIds?: string[];
    };
    err.status = res.status;
    err.details = data?.details;
    err.pendingReviewTransactionIds = data?.pendingReviewTransactionIds;
    throw err;
  }
  return data as T;
}

export async function loginWithEmail(email: string, password: string): Promise<AuthEnvelope> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await handleResponse<AuthEnvelope>(res);
  if (data.token) {
    setAuthToken(data.token);
  }
  return data;
}

export async function fetchCurrentSession(): Promise<AuthEnvelope> {
  const res = await fetch('/api/auth/me', {
    headers: authHeaders(),
  });
  return handleResponse<AuthEnvelope>(res);
}

export async function logoutSession(): Promise<void> {
  await fetch('/api/auth/logout', {
    method: 'POST',
    headers: authHeaders(),
  }).catch(() => undefined);
  setAuthToken(null);
}

export async function fetchPlatformState(): Promise<StateEnvelope> {
  const res = await fetch('/api/state', {
    headers: authHeaders(),
  });
  return handleResponse<StateEnvelope>(res);
}

export async function createFarmerOffer(payload: {
  farmerName: string;
  commodity: CommodityType;
  stockKg: number;
  expectedPricePerKg: number;
  grade: QualityGrade;
  lat: number;
  lng: number;
  locationLabel: string;
}): Promise<StateEnvelope> {
  const res = await fetch('/api/offers', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<StateEnvelope>(res);
}

export async function createCollectorDemand(payload: {
  collectorId?: string;
  collectorName: string;
  commodity: CommodityType;
  neededKg: number;
  maxPricePerKg: number;
  minGrade: QualityGrade;
  lat: number;
  lng: number;
  locationLabel: string;
}): Promise<StateEnvelope> {
  const res = await fetch('/api/demands', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<StateEnvelope>(res);
}

export async function runAiMatchmaking(commodity: CommodityType): Promise<AgentRunResult> {
  const res = await fetch('/api/agent/match', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ commodity }),
  });
  const data = await handleResponse<AgentRunResult>(res);
  if (data.quotaExceeded) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
  return data;
}

export async function submitTransactionDecision(
  txId: string,
  payload: { actor: 'farmer' | 'collector'; decision: 'approve' | 'reject'; reason?: string }
): Promise<DecisionResult> {
  const res = await fetch(`/api/transactions/${encodeURIComponent(txId)}/decision`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await handleResponse<DecisionResult>(res);
  if (data.autoRematch?.quotaExceeded) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
  return data;
}

export async function advanceDeliveryStatus(
  txId: string,
  status: 'IN_TRANSIT' | 'DELIVERED'
): Promise<StateEnvelope> {
  const res = await fetch(`/api/transactions/${encodeURIComponent(txId)}/status`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ status }),
  });
  return handleResponse<StateEnvelope>(res);
}

export async function submitQualityReview(
  txId: string,
  payload: {
    rating: number;
    freshnessNote: string;
    gradeComplianceNote: string;
    weightShrinkagePercent: number;
    conditionNotes: string;
  }
): Promise<StateEnvelope> {
  const res = await fetch(`/api/transactions/${encodeURIComponent(txId)}/review`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse<StateEnvelope>(res);
}

export async function fetchPertaminaPrices(): Promise<{
  region: 'Jawa Barat';
  catalog: PertaminaPriceEntry[];
  current: FuelConfig;
  syncedAt: string;
}> {
  const res = await fetch('/api/fuel/pertamina', {
    headers: authHeaders(),
  });
  return handleResponse(res);
}

export async function syncPertaminaFuel(
  product: PertaminaProduct
): Promise<StateEnvelope & { fuelConfig: FuelConfig }> {
  const res = await fetch('/api/fuel/sync-pertamina', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ product }),
  });
  return handleResponse(res);
}

export async function updateFuelConfig(
  payload: FuelUpdatePayload
): Promise<StateEnvelope & { fuelConfig: FuelConfig }> {
  const res = await fetch('/api/admin/fuel-config', {
    method: 'PUT',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return handleResponse(res);
}

export async function fetchChatState(): Promise<ChatStateEnvelope> {
  const res = await fetch('/api/chat/state', {
    headers: authHeaders(),
  });
  return handleResponse<ChatStateEnvelope>(res);
}

export async function sendChatMessage(text: string): Promise<ChatMessageResponse> {
  const res = await fetch('/api/chat/message', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ text }),
  });
  return handleResponse<ChatMessageResponse>(res);
}

export async function deleteCashflowEntry(entryId: string): Promise<{
  cashflowEntries: CashflowEntry[];
  monthlySummary: MonthlyCashflowSummary;
}> {
  const res = await fetch(`/api/chat/cashflow/${encodeURIComponent(entryId)}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  return handleResponse(res);
}

export async function regenerateTelegramCode(): Promise<{ telegramLink: TelegramLink }> {
  const res = await fetch('/api/telegram/regenerate-code', {
    method: 'POST',
    headers: authHeaders(),
  });
  return handleResponse(res);
}

export async function simulateTelegramMessage(text: string): Promise<ChatMessageResponse> {
  const res = await fetch('/api/telegram/simulate', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ text }),
  });
  return handleResponse<ChatMessageResponse>(res);
}

export async function fetchTelegramStatus(): Promise<TelegramTransportStatus> {
  const res = await fetch('/api/telegram/status', {
    headers: authHeaders(),
  });
  return handleResponse<TelegramTransportStatus>(res);
}

export async function setupTelegramWebhook(webhookUrl?: string): Promise<{
  ok: boolean;
  description?: string;
  telegramStatus: TelegramTransportStatus;
}> {
  const res = await fetch('/api/telegram/setup-webhook', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(webhookUrl ? { webhookUrl } : {}),
  });
  return handleResponse(res);
}

export async function startTelegramPolling(deleteExistingWebhook = true): Promise<{
  ok: boolean;
  telegramStatus: TelegramTransportStatus;
}> {
  const res = await fetch('/api/telegram/start-polling', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ deleteExistingWebhook }),
  });
  return handleResponse(res);
}

export async function resetDemoDatabase(): Promise<StateEnvelope> {
  const res = await fetch('/api/admin/reset-demo', {
    method: 'POST',
    headers: authHeaders(),
  });
  return handleResponse<StateEnvelope>(res);
}
