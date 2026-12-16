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

export interface FuelConfig {
  fuelType: string;
  pricePerLiterIdr: number;
  consumptionKmPerLiter: number;
  vehicleClass: string;
  updatedAt: string;
}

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

export interface AppDatabaseState {
  fuelConfig: FuelConfig;
  offers: FarmerOffer[];
  demands: CollectorDemand[];
  transactions: Transaction[];
  reviews: QualityReview[];
  auditLogs: AgentAuditLog[];
  rejectedPairs: RejectedPair[];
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

export const FARM_LOCATION_PRESETS: Coordinates[] = [
  { label: 'Cikajang, Garut (Sentra Cabai)', lat: -7.362, lng: 107.792 },
  { label: 'Wanasari, Brebes (Sentra Bawang)', lat: -6.8731, lng: 109.0422 },
  { label: 'Lembang, Bandung Barat', lat: -6.8115, lng: 107.6178 },
  { label: 'Batu, Malang (Sentra Hortikultura)', lat: -7.8711, lng: 112.5269 },
  { label: 'Dieng, Wonosobo (Sentra Kentang)', lat: -7.2056, lng: 109.9089 },
  { label: 'Grobogan, Jawa Tengah (Sentra Jagung)', lat: -7.0281, lng: 110.9225 },
];

export const WAREHOUSE_LOCATION_PRESETS: Coordinates[] = [
  { label: 'Pasar Induk Kramat Jati, Jakarta Timur', lat: -6.2889, lng: 106.8662 },
  { label: 'Pasar Induk Caringin, Bandung', lat: -6.9428, lng: 107.5812 },
  { label: 'Pasar Johar / Gudang Agro Semarang', lat: -6.9708, lng: 110.4256 },
  { label: 'Pasar Induk Cibitung, Bekasi', lat: -6.2636, lng: 107.0908 },
  { label: 'Pasar Induk Gadang, Malang', lat: -8.0155, lng: 112.6317 },
  { label: 'Pasar Induk Giwangan, Yogyakarta', lat: -7.8342, lng: 110.3886 },
];
