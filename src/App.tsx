import { useEffect, useState } from 'react';
import { Loader2, LogOut, Menu, X } from 'lucide-react';
import {
  AuthUser,
  CommodityType,
  KpiMetrics,
  PertaminaProduct,
  PublicDatabaseState,
  QualityGrade,
  Transaction,
} from './domain/types';
import {
  advanceDeliveryStatus,
  createCollectorDemand,
  createFarmerOffer,
  FuelUpdatePayload,
  loginWithEmail,
  logoutSession,
  resetDemoDatabase,
  runAiMatchmaking,
  submitQualityReview,
  submitTransactionDecision,
  syncPertaminaFuel,
  updateFuelConfig,
} from './services/api';
import { LoginScreen } from './components/LoginScreen';
import { OverviewDashboard } from './components/OverviewDashboard';
import { DualRateCardView } from './components/DualRateCardView';
import { FarmerPortal } from './components/FarmerPortal';
import { CollectorPortal } from './components/CollectorPortal';
import { ChatAssistantPanel } from './components/ChatAssistantPanel';
import { AuditAndAdminPanel } from './components/AuditAndAdminPanel';
import { AdminDashboard } from './components/AdminDashboard';

type NavTab = 'overview' | 'ratecards' | 'market' | 'chat' | 'audit' | 'admin';

const MEMBER_NAV_ITEMS: Array<{ id: NavTab; label: string }> = [
  { id: 'overview', label: 'Ringkasan' },
  { id: 'ratecards', label: 'Transaksi' },
  { id: 'market', label: 'Pasar' },
  { id: 'chat', label: 'Chat AI' },
  { id: 'audit', label: 'Pengaturan' },
];

const ADMIN_NAV_ITEMS: Array<{ id: NavTab; label: string }> = [
  { id: 'admin', label: 'Analitik Jabar' },
];

const ROLE_LABELS: Record<AuthUser['role'], string> = {
  farmer: 'Petani',
  collector: 'Pengepul',
  admin: 'Admin (Read-Only)',
};

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [marketMode, setMarketMode] = useState<'farmer' | 'collector'>('farmer');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [state, setState] = useState<PublicDatabaseState | null>(null);
  const [kpis, setKpis] = useState<KpiMetrics | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [infoBanner, setInfoBanner] = useState<string | null>(null);
  const [selectedCommodity, setSelectedCommodity] = useState<CommodityType>('Cabai Merah');
  const [isMatching, setIsMatching] = useState(false);
  const [busyTxId, setBusyTxId] = useState<string | null>(null);
  const [highlightedTxId, setHighlightedTxId] = useState<string | null>(null);
  const [mapsQuotaReached, setMapsQuotaReached] = useState(false);

  useEffect(() => {
    const onQuota = () => setMapsQuotaReached(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  async function handleLogin(email: string, password: string) {
    const res = await loginWithEmail(email, password);
    setUser(res.user);
    setState(res.state);
    setKpis(res.kpis);
    setErrorBanner(null);
    setInfoBanner(null);
    setMobileMenuOpen(false);
    setHighlightedTxId(res.state.transactions[0]?.id ?? null);
    if (res.user.role === 'admin') {
      setActiveTab('admin');
    } else {
      setActiveTab('overview');
      setMarketMode(res.user.role === 'collector' ? 'collector' : 'farmer');
    }
  }

  async function handleLogout() {
    await logoutSession();
    setUser(null);
    setState(null);
    setKpis(null);
    setErrorBanner(null);
    setInfoBanner(null);
    setHighlightedTxId(null);
    setMobileMenuOpen(false);
  }

  function handleApiError(err: unknown, fallback: string) {
    const status = (err as { status?: number })?.status;
    if (status === 401) {
      void handleLogout();
      return;
    }
    setErrorBanner(err instanceof Error ? err.message : fallback);
  }

  async function handleRunAgent(commodity: CommodityType) {
    if (!user || user.role === 'admin') return;
    setErrorBanner(null);
    setInfoBanner(null);
    setIsMatching(true);
    try {
      const res = await runAiMatchmaking(commodity);
      setState(res.state);
      setKpis(res.kpis);
      if (res.transaction) {
        setHighlightedTxId(res.transaction.id);
        setInfoBanner(
          `Pasangan ${res.transaction.commodity} ditemukan dalam ${(res.auditLog.elapsedMs / 1000).toFixed(1)} detik. Menunggu persetujuan kedua pihak.`
        );
        setActiveTab('ratecards');
      } else {
        setInfoBanner(res.auditLog.reasoningTrace);
      }
    } catch (err) {
      handleApiError(err, 'Gagal mencocokkan komoditas.');
    } finally {
      setIsMatching(false);
    }
  }

  async function handleCreateOffer(payload: {
    farmerName: string;
    commodity: CommodityType;
    stockKg: number;
    expectedPricePerKg: number;
    grade: QualityGrade;
    lat: number;
    lng: number;
    locationLabel: string;
  }) {
    setErrorBanner(null);
    const res = await createFarmerOffer(payload);
    setState(res.state);
    setKpis(res.kpis);
  }

  async function handleCreateDemand(payload: {
    collectorId?: string;
    collectorName: string;
    commodity: CommodityType;
    neededKg: number;
    maxPricePerKg: number;
    minGrade: QualityGrade;
    lat: number;
    lng: number;
    locationLabel: string;
  }) {
    setErrorBanner(null);
    const res = await createCollectorDemand(payload);
    setState(res.state);
    setKpis(res.kpis);
  }

  async function handleDecision(
    txId: string,
    actor: 'farmer' | 'collector',
    decision: 'approve' | 'reject'
  ) {
    setErrorBanner(null);
    setInfoBanner(null);
    setBusyTxId(txId);
    try {
      const res = await submitTransactionDecision(txId, { actor, decision });
      setState(res.state);
      setKpis(res.kpis);
      if (decision === 'reject' && res.autoRematch?.message) {
        setInfoBanner(res.autoRematch.message);
        if (res.autoRematch.newTransactionId) {
          setHighlightedTxId(res.autoRematch.newTransactionId);
        }
      } else if (res.transaction?.status === 'DEAL') {
        setInfoBanner('Deal terkonfirmasi! Stok dikurangi, jadwal kirim siap, dan otomatis masuk buku kas.');
      } else {
        setInfoBanner(
          `Persetujuan ${actor === 'farmer' ? 'Petani' : 'Pengepul'} tercatat. Menunggu pihak satunya.`
        );
      }
    } catch (err) {
      handleApiError(err, 'Gagal memproses keputusan.');
    } finally {
      setBusyTxId(null);
    }
  }

  async function handleAdvanceStatus(txId: string, status: 'IN_TRANSIT' | 'DELIVERED') {
    setErrorBanner(null);
    setInfoBanner(null);
    setBusyTxId(txId);
    try {
      const res = await advanceDeliveryStatus(txId, status);
      setState(res.state);
      setKpis(res.kpis);
      setInfoBanner(
        status === 'IN_TRANSIT'
          ? 'Barang sedang dikirim.'
          : 'Barang tiba di gudang. Pengepul silakan mengisi ulasan kualitas.'
      );
    } catch (err) {
      handleApiError(err, 'Gagal memperbarui status.');
    } finally {
      setBusyTxId(null);
    }
  }

  async function handleSubmitReview(
    txId: string,
    payload: {
      rating: number;
      freshnessNote: string;
      gradeComplianceNote: string;
      weightShrinkagePercent: number;
      conditionNotes: string;
    }
  ) {
    setErrorBanner(null);
    setInfoBanner(null);
    setBusyTxId(txId);
    try {
      const res = await submitQualityReview(txId, payload);
      setState(res.state);
      setKpis(res.kpis);
      setInfoBanner('Ulasan tersimpan. Transaksi selesai dan reputasi petani diperbarui.');
    } catch (err) {
      handleApiError(err, 'Gagal menyimpan ulasan.');
    } finally {
      setBusyTxId(null);
    }
  }

  async function handleSaveFuelConfig(payload: FuelUpdatePayload) {
    const res = await updateFuelConfig(payload);
    setState(res.state);
    setKpis(res.kpis);
  }

  async function handleSyncPertamina(product: PertaminaProduct) {
    const res = await syncPertaminaFuel(product);
    setState(res.state);
    setKpis(res.kpis);
  }

  async function handleResetDemo() {
    const res = await resetDemoDatabase();
    setState(res.state);
    setKpis(res.kpis);
    setHighlightedTxId(res.state.transactions[0]?.id ?? null);
  }

  function handleNavigateTab(
    tab: 'overview' | 'ratecards' | 'market' | 'chat' | 'audit',
    mode?: 'farmer' | 'collector'
  ) {
    if (mode) setMarketMode(mode);
    setActiveTab(tab);
  }

  function handleSelectForMap(tx: Transaction) {
    setHighlightedTxId(tx.id);
    setActiveTab('overview');
  }

  if (!user || !state || !kpis) {
    return (
      <>
        {mapsQuotaReached && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2 text-xs text-center">
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </div>
        )}
        <LoginScreen onLogin={handleLogin} />
      </>
    );
  }

  const navItems = user.role === 'admin' ? ADMIN_NAV_ITEMS : MEMBER_NAV_ITEMS;
  const highlightedTransaction =
    state.transactions.find((t) => t.id === highlightedTxId) || state.transactions[0] || null;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Mandatory Demo Key Quota Banner (Google Maps Platform Section 8 Case A) */}
      {mapsQuotaReached && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2 text-xs text-center sticky top-0 z-50">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Clean 3-Zone Top Bar (No Sidebar) */}
      <header className="h-16 bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-5xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4 sm:gap-6">
          <button
            type="button"
            onClick={() => setActiveTab(user.role === 'admin' ? 'admin' : 'overview')}
            className="inline-flex items-center gap-2 text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            <img
              src="/assets/aistudio/Tanitera_Logo_f06c45ca.png"
              alt="Logo TaniTera"
              className="w-10 h-10 object-contain shrink-0"
            />
            <span>TaniTera</span>
          </button>

          <nav className="hidden md:flex items-center gap-5 text-sm" aria-label="Navigasi utama">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-emerald-700 text-slate-900 font-semibold'
                      : 'border-transparent text-slate-500 hover:text-slate-900 font-medium'
                  }`}
                >
                  {item.label}
                  {item.id === 'ratecards' && kpis.pendingApprovalCount > 0 && (
                    <span className="ml-1.5 font-mono text-xs text-amber-700 tabular-nums">
                      ({kpis.pendingApprovalCount})
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <span className="hidden lg:inline text-xs text-slate-500 whitespace-nowrap">
              {ROLE_LABELS[user.role]}
            </span>

            {user.role !== 'admin' && (
              <button
                type="button"
                disabled={isMatching}
                onClick={() => void handleRunAgent(selectedCommodity)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
              >
                {isMatching ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span>Proses...</span>
                  </>
                ) : (
                  <span>Cocokkan AI</span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleLogout()}
              aria-label="Keluar"
              className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Keluar</span>
            </button>

            {navItems.length > 1 && (
              <button
                type="button"
                aria-label="Buka menu navigasi"
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="md:hidden p-2 -mr-2 text-slate-600 hover:text-slate-900"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            )}
          </div>
        </div>

        {/* Simple mobile dropdown nav */}
        {mobileMenuOpen && (
          <nav
            className="md:hidden bg-white border-b border-slate-200 px-4 py-2 flex flex-col"
            aria-label="Navigasi mobile"
          >
            <div className="py-2 text-xs text-slate-500 border-b border-slate-100 mb-1">
              {user.displayName} · {ROLE_LABELS[user.role]}
            </div>
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`py-2.5 text-left text-sm ${
                    active ? 'text-emerald-800 font-semibold' : 'text-slate-600 font-medium'
                  }`}
                >
                  {item.label}
                  {item.id === 'ratecards' && kpis.pendingApprovalCount > 0 && (
                    <span className="ml-1.5 font-mono text-xs text-amber-700 tabular-nums">
                      ({kpis.pendingApprovalCount})
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        {errorBanner && (
          <div
            role="alert"
            className="bg-red-50 border border-red-200 text-red-900 rounded-lg px-4 py-3 text-sm flex items-center justify-between gap-4"
          >
            <span>{errorBanner}</span>
            <button
              type="button"
              aria-label="Tutup pesan galat"
              onClick={() => setErrorBanner(null)}
              className="text-red-700 hover:text-red-950 font-semibold whitespace-nowrap text-xs"
            >
              Tutup
            </button>
          </div>
        )}

        {infoBanner && (
          <div
            role="status"
            className="bg-emerald-50 border border-emerald-200 text-emerald-950 rounded-lg px-4 py-3 text-sm flex items-center justify-between gap-4"
          >
            <span>{infoBanner}</span>
            <button
              type="button"
              aria-label="Tutup notifikasi"
              onClick={() => setInfoBanner(null)}
              className="text-emerald-800 hover:text-emerald-950 font-semibold whitespace-nowrap text-xs"
            >
              Tutup
            </button>
          </div>
        )}

        {user.role === 'admin' ? (
          <AdminDashboard state={state} kpis={kpis} />
        ) : (
          <>
            {activeTab === 'overview' && (
              <OverviewDashboard
                state={state}
                kpis={kpis}
                userRole={user.role}
                selectedCommodity={selectedCommodity}
                onSelectCommodity={setSelectedCommodity}
                isMatching={isMatching}
                onRunAgent={handleRunAgent}
                highlightedTransaction={highlightedTransaction}
                onNavigateTab={handleNavigateTab}
              />
            )}

            {activeTab === 'ratecards' && (
              <DualRateCardView
                transactions={state.transactions}
                reviews={state.reviews}
                viewMode="both"
                currentRole={user.role}
                busyTxId={busyTxId}
                onDecision={handleDecision}
                onAdvanceStatus={handleAdvanceStatus}
                onSubmitReview={handleSubmitReview}
                onSelectForMap={handleSelectForMap}
              />
            )}

            {activeTab === 'market' && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h1 className="text-lg font-bold text-slate-900">Pasar Komoditas Jawa Barat</h1>
                    <p className="text-sm text-slate-500 mt-0.5">
                      Catat stok hasil panen petani atau kebutuhan beli pengepul di wilayah Jawa Barat.
                    </p>
                  </div>

                  <div
                    className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit shrink-0"
                    role="tablist"
                    aria-label="Pilih peran pasar"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={marketMode === 'farmer'}
                      onClick={() => setMarketMode('farmer')}
                      className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        marketMode === 'farmer'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Petani (Jual)
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={marketMode === 'collector'}
                      onClick={() => setMarketMode('collector')}
                      className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        marketMode === 'collector'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Pengepul (Beli)
                    </button>
                  </div>
                </div>

                {marketMode === 'farmer' ? (
                  <FarmerPortal
                    state={state}
                    defaultFarmerName={user.role === 'farmer' ? user.displayName : ''}
                    readOnly={user.role !== 'farmer'}
                    onCreateOffer={handleCreateOffer}
                  />
                ) : (
                  <CollectorPortal
                    state={state}
                    defaultCollectorName={user.role === 'collector' ? user.displayName : ''}
                    readOnly={user.role !== 'collector'}
                    onCreateDemand={handleCreateDemand}
                    onOpenTransactions={() => setActiveTab('ratecards')}
                  />
                )}
              </div>
            )}

            {activeTab === 'chat' && <ChatAssistantPanel user={user} />}

            {activeTab === 'audit' && (
              <AuditAndAdminPanel
                state={state}
                onSaveFuelConfig={handleSaveFuelConfig}
                onSyncPertamina={handleSyncPertamina}
                onResetDemo={handleResetDemo}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
