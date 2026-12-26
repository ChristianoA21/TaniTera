export type UserRole = 'farmer' | 'collector' | 'admin';

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  displayName: string;
  linkedEntityId?: string;
  linkedLocation?: string;
}

export interface StoredUser extends AuthUser {
  passwordHash: string;
  passwordSalt: string;
}

export type CommodityType =
  | 'Cabai Merah'
  | 'Bawang Merah'
  | 'Jagung'
  | 'Tomat'
  | 'Kentang'
  | 'Beras Organik';

export type QualityGrade = 'Grade A' | 'Grade B' | 'Grade C';

export type ListingStatus = 'ACTIVE' | 'MATCHING_IN_PROGRESS' | 'FULFILLED' | 'CANCELLED';

export type TransactionStatus =
  | 'ACTIVE'
  | 'MATCHING_IN_PROGRESS'
  | 'PENDING_APPROVAL'
  | 'REJECTED'
  | 'DEAL'
  | 'IN_TRANSIT'
  | 'DELIVERED'
  | 'COMPLETED_REVIEWED';

export interface Coordinates {
  lat: number;
  lng: number;
  label: string;
}

export interface FarmerOffer {
  id: string;
  farmerId: string;
  farmerName: string;
  commodity: CommodityType;
  initialStockKg: number;
  remainingStockKg: number;
  expectedPricePerKg: number;
  location: Coordinates;
  grade: QualityGrade;
  status: ListingStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CollectorDemand {
  id: string;
  collectorId: string;
  collectorName: string;
  commodity: CommodityType;
  initialNeededKg: number;
  remainingNeededKg: number;
  maxPricePerKg: number;
  location: Coordinates;
  minGrade: QualityGrade;
  status: ListingStatus;
  createdAt: string;
  updatedAt: string;
}

export type PertaminaProduct =
  | 'Pertalite'
  | 'Pertamax'
  | 'Bio Solar'
  | 'Dexlite'
  | 'Pertamina Dex';

export type FuelSourceMode = 'pertamina_auto' | 'manual_fallback';

export interface FuelConfig {
  fuelType: string;
  pertaminaProduct: PertaminaProduct;
  sourceMode: FuelSourceMode;
  region: 'Jawa Barat';
  pricePerLiterIdr: number;
  consumptionKmPerLiter: number;
  vehicleClass: string;
  lastSyncedAt: string;
  syncStatusMessage: string;
  updatedAt: string;
}

export interface PertaminaPriceEntry {
  product: PertaminaProduct;
  pricePerLiterIdr: number;
  region: 'Jawa Barat';
  category: 'Subsidi' | 'Non-Subsidi';
  recommendedFor: string;
}

export const PERTAMINA_WEST_JAVA_PRICES: PertaminaPriceEntry[] = [
  {
    product: 'Bio Solar',
    pricePerLiterIdr: 6800,
    region: 'Jawa Barat',
    category: 'Subsidi',
    recommendedFor: 'Truk Engkel / Logistik Berat',
  },
  {
    product: 'Pertalite',
    pricePerLiterIdr: 10000,
    region: 'Jawa Barat',
    category: 'Subsidi',
    recommendedFor: 'Pikap Bensin / Armada Ringan',
  },
  {
    product: 'Pertamax',
    pricePerLiterIdr: 12100,
    region: 'Jawa Barat',
    category: 'Non-Subsidi',
    recommendedFor: 'Pikap Bensin / Kurir Cepat',
  },
  {
    product: 'Dexlite',
    pricePerLiterIdr: 13500,
    region: 'Jawa Barat',
    category: 'Non-Subsidi',
    recommendedFor: 'Truk Ringan / Pikap L300',
  },
  {
    product: 'Pertamina Dex',
    pricePerLiterIdr: 14000,
    region: 'Jawa Barat',
    category: 'Non-Subsidi',
    recommendedFor: 'Armada Diesel Berpendingin',
  },
];

export interface RouteFuelResult {
  oneWayDistanceKm: number;
  roundTripDistanceKm: number;
  estimatedDurationMinutes: number;
  fuelLitersNeeded: number;
  totalFuelCostIdr: number;
  farmerFuelShareIdr: number;
  collectorFuelShareIdr: number;
  encodedPolyline?: string;
  routeSource: 'google_routes_api' | 'road_estimate_fallback';
}

export interface FarmerRateCard {
  volumeKg: number;
  dealPricePerKg: number;
  grossTotalIdr: number;
  fuelDeductionIdr: number;
  netTotalReceivedIdr: number;
  netPricePerKg: number;
  roundTripDistanceKm: number;
  collectorName: string;
  collectorLocationLabel: string;
  aiReasoningSummary: string;
}

export interface CollectorRateCard {
  volumeKg: number;
  dealPricePerKg: number;
  commodityCostIdr: number;
  fuelAdditionIdr: number;
  landedCostTotalIdr: number;
  landedCostPerKg: number;
  roundTripDistanceKm: number;
  farmerName: string;
  farmerLocationLabel: string;
  claimedGrade: QualityGrade;
  farmerAverageRating: number | null;
  farmerReviewCount: number;
  qualityReputationSummary: string;
}

export interface DeliverySchedule {
  dispatchWindow: string;
  pickupLocation: string;
  dropoffLocation: string;
  vehicleRecommendation: string;
  instructions: string;
  confirmedAt: string;
}

export interface QualityReview {
  id: string;
  transactionId: string;
  farmerId: string;
  farmerName: string;
  collectorId: string;
  collectorName: string;
  commodity: CommodityType;
  claimedGrade: QualityGrade;
  rating: number;
  freshnessNote: string;
  gradeComplianceNote: string;
  weightShrinkagePercent: number;
  conditionNotes: string;
  createdAt: string;
}

export interface Transaction {
  id: string;
  offerId: string;
  demandId: string;
  farmerId: string;
  farmerName: string;
  collectorId: string;
  collectorName: string;
  commodity: CommodityType;
  grade: QualityGrade;
  volumeKg: number;
  dealPricePerKg: number;
  routeFuel: RouteFuelResult;
  farmerRateCard: FarmerRateCard;
  collectorRateCard: CollectorRateCard;
  status: TransactionStatus;
  farmerApproved: boolean;
  collectorApproved: boolean;
  rejectedBy?: 'farmer' | 'collector' | 'timeout';
  rejectionReason?: string;
  attemptNumber: number;
  auditLogId: string;
  deliverySchedule?: DeliverySchedule;
  reviewId?: string;
  createdAt: string;
  dealLockedAt?: string;
  deliveredAt?: string;
  reviewedAt?: string;
  updatedAt: string;
}

export interface AgentToolCallLog {
  step: number;
  toolName:
    | 'get_active_offers'
    | 'get_active_demands'
    | 'calculate_route_and_fuel'
    | 'get_farmer_quality_history'
    | 'generate_rate_cards';
  arguments: Record<string, unknown>;
  resultSummary: string;
  durationMs: number;
}

export interface AgentAuditLog {
  id: string;
  commodity: CommodityType;
  triggerType: 'manual' | 'auto_fallback_rematch';
  triggeredByTransactionId?: string;
  modelUsed: string;
  elapsedMs: number;
  fuelConfigSnapshot: FuelConfig;
  toolCalls: AgentToolCallLog[];
  reasoningTrace: string;
  selectedMatch?: {
    offerId: string;
    demandId: string;
    transactionId: string;
    farmerNetTotalIdr: number;
    collectorLandedCostIdr: number;
  };
  outcome: 'matched' | 'no_viable_match' | 'error';
  errorMessage?: string;
  createdAt: string;
}

export interface KpiMetrics {
  matchAcceptanceRatePercent: number;
  acceptedFirstOrSecondAttemptCount: number;
  decidedMatchesCount: number;
  averageTimeToDealMinutes: number;
  reviewCompletionRatePercent: number;
  deliveredCount: number;
  reviewedCount: number;
  activeOffersCount: number;
  activeDemandsCount: number;
  pendingApprovalCount: number;
}

export interface RejectedPair {
  offerId: string;
  demandId: string;
  rejectedAt: string;
}

export interface CashflowEntry {
  id: string;
  ownerId: string;
  ownerRole: 'farmer' | 'collector';
  ownerName: string;
  type: 'income' | 'expense';
  amountIdr: number;
  category: string;
  description: string;
  commodity?: CommodityType;
  quantityKg?: number;
  source: 'web_chat' | 'telegram' | 'transaction';
  date: string; // YYYY-MM-DD
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  ownerId: string;
  ownerRole: 'farmer' | 'collector';
  role: 'user' | 'assistant';
  content: string;
  source: 'web' | 'telegram';
  createdAt: string;
}

export interface TelegramLink {
  ownerId: string;
  ownerRole: 'farmer' | 'collector';
  ownerName: string;
  linkCode: string;
  linked: boolean;
  telegramChatId?: string;
  telegramUsername?: string;
  linkedAt?: string;
}

export interface CommodityMarketSummary {
  commodity: CommodityType;
  averageFarmerPricePerKg: number;
  minFarmerPricePerKg: number;
  maxFarmerPricePerKg: number;
  totalSupplyKg: number;
  totalDemandKg: number;
  offerCount: number;
  demandCount: number;
  regions: string[];
}

export interface AdminAnalyticsSummary {
  region: 'Jawa Barat';
  totalTransactions: number;
  completedTransactions: number;
  totalVolumeKg: number;
  totalTransactionValueIdr: number;
  commoditySummaries: CommodityMarketSummary[];
  regionPriceRows: Array<{
    region: string;
    commodity: CommodityType;
    averagePricePerKg: number;
    supplyKg: number;
    listingCount: number;
  }>;
}

export interface AppDatabaseState {
  fuelConfig: FuelConfig;
  users: StoredUser[];
  offers: FarmerOffer[];
  demands: CollectorDemand[];
  transactions: Transaction[];
  reviews: QualityReview[];
  auditLogs: AgentAuditLog[];
  rejectedPairs: RejectedPair[];
  cashflowEntries: CashflowEntry[];
  chatMessages: ChatMessage[];
  telegramLinks: TelegramLink[];
}

/** Public view of database state returned to browser (never contains password hashes). */
export interface PublicDatabaseState {
  fuelConfig: FuelConfig;
  offers: FarmerOffer[];
  demands: CollectorDemand[];
  transactions: Transaction[];
  reviews: QualityReview[];
  auditLogs: AgentAuditLog[];
  rejectedPairs: RejectedPair[];
  marketSummaries: CommodityMarketSummary[];
  adminAnalytics?: AdminAnalyticsSummary;
}

export const COMMODITIES: CommodityType[] = [
  'Cabai Merah',
  'Bawang Merah',
  'Jagung',
  'Tomat',
  'Kentang',
  'Beras Organik',
];

export const QUALITY_GRADES: QualityGrade[] = ['Grade A', 'Grade B', 'Grade C'];

/**
 * Bounding box strictly scoped to Provinsi Jawa Barat (PRD Section 1).
 */
export const WEST_JAVA_BOUNDS = {
  minLat: -7.85,
  maxLat: -5.85,
  minLng: 106.35,
  maxLng: 108.9,
} as const;

export const WEST_JAVA_CENTER = { lat: -6.88, lng: 107.62 };

export const FARM_LOCATION_PRESETS: Coordinates[] = [
  { label: 'Cikajang, Garut', lat: -7.362, lng: 107.792 },
  { label: 'Lembang, Bandung Barat', lat: -6.8115, lng: 107.6178 },
  { label: 'Ciwidey, Kab. Bandung', lat: -7.0928, lng: 107.4563 },
  { label: 'Argapura, Majalengka', lat: -6.8962, lng: 108.3168 },
  { label: 'Haurgeulis, Indramayu', lat: -6.4589, lng: 107.9432 },
  { label: 'Cisaat, Sukabumi', lat: -6.9045, lng: 106.8902 },
  { label: 'Singaparna, Tasikmalaya', lat: -7.3512, lng: 108.1111 },
  { label: 'Rengasdengklok, Karawang', lat: -6.1586, lng: 107.2959 },
];

export const WAREHOUSE_LOCATION_PRESETS: Coordinates[] = [
  { label: 'Pasar Induk Caringin, Bandung', lat: -6.9428, lng: 107.5812 },
  { label: 'Pasar Induk Cibitung, Bekasi', lat: -6.2636, lng: 107.0908 },
  { label: 'Pasar Gedebage, Bandung', lat: -6.9472, lng: 107.6941 },
  { label: 'Pasar Induk Kemang, Bogor', lat: -6.5515, lng: 106.7689 },
  { label: 'Pasar Jagasatru, Cirebon', lat: -6.7277, lng: 108.5621 },
  { label: 'Pasar Cikurubuk, Tasikmalaya', lat: -7.3401, lng: 108.2036 },
  { label: 'Pasar Baru, Karawang', lat: -6.3052, lng: 107.3022 },
  { label: 'Pasar Tanah Baru, Depok', lat: -6.3821, lng: 106.8124 },
];
