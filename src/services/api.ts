import {
  AgentAuditLog,
  AppDatabaseState,
  CommodityType,
  FuelConfig,
  KpiMetrics,
  QualityGrade,
  Transaction,
} from '../domain/types';

export interface StateEnvelope {
  state: AppDatabaseState;
  kpis: KpiMetrics;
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

async function handleResponse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (res.status === 429 || data?.quotaExceeded) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
  if (!res.ok) {
    const err = new Error(data?.error || `Permintaan gagal (${res.status})`) as Error & {
      details?: Record<string, string>;
      pendingReviewTransactionIds?: string[];
    };
    err.details = data?.details;
    err.pendingReviewTransactionIds = data?.pendingReviewTransactionIds;
    throw err;
  }
  return data as T;
}

export async function fetchPlatformState(): Promise<StateEnvelope> {
  const res = await fetch('/api/state');
  return handleResponse<StateEnvelope>(res);
}

export async function createFarmerOffer(payload: {
  farmerId?: string;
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
    headers: { 'Content-Type': 'application/json' },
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
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleResponse<StateEnvelope>(res);
}

export async function runAiMatchmaking(commodity: CommodityType): Promise<AgentRunResult> {
  const res = await fetch('/api/agent/match', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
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
    headers: { 'Content-Type': 'application/json' },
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
    headers: { 'Content-Type': 'application/json' },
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
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleResponse<StateEnvelope>(res);
}

export async function updateFuelConfig(
  payload: Omit<FuelConfig, 'updatedAt'>
): Promise<StateEnvelope> {
  const res = await fetch('/api/admin/fuel-config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleResponse<StateEnvelope>(res);
}

export async function resetDemoDatabase(): Promise<StateEnvelope> {
  const res = await fetch('/api/admin/reset-demo', { method: 'POST' });
  return handleResponse<StateEnvelope>(res);
}
