import { useEffect, useState } from 'react';
import {
  FileCheck2,
  LayoutDashboard,
  Loader2,
  Menu,
  Play,
  ShieldCheck,
  Sprout,
  Store,
  X,
} from 'lucide-react';
import { AppDatabaseState, CommodityType, FuelConfig, KpiMetrics, QualityGrade, Transaction } from './domain/types';
import {
  advanceDeliveryStatus,
  createCollectorDemand,
  createFarmerOffer,
  fetchPlatformState,
  resetDemoDatabase,
  runAiMatchmaking,
  submitQualityReview,
  submitTransactionDecision,
  updateFuelConfig,
} from './services/api';
import { OverviewDashboard } from './components/OverviewDashboard';
import { DualRateCardView } from './components/DualRateCardView';
import { FarmerPortal } from './components/FarmerPortal';
import { CollectorPortal } from './components/CollectorPortal';
import { AuditAndAdminPanel } from './components/AuditAndAdminPanel';

type NavTab = 'overview' | 'ratecards' | 'farmer' | 'collector' | 'audit';

const NAV_ITEMS: Array<{ id: NavTab; label: string; breadcrumb: string }> = [
  { id: 'overview', label: 'Ringkasan Pasar', breadcrumb: 'Ringkasan Pasar & Peta' },
  { id: 'ratecards', label: 'Dual Rate Card', breadcrumb: 'Dual Rate Card & HITL' },
  { id: 'farmer', label: 'Portal Petani', breadcrumb: 'Portal Petani (Produsen)' },
  { id: 'collector', label: 'Portal Pengepul', breadcrumb: 'Portal Pengepul (Pembeli)' },
  { id: 'audit', label: 'Audit AI & BBM', breadcrumb: 'Audit Agen AI & Pengaturan BBM' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [state, setState] = useState<AppDatabaseState | null>(null);
  const [kpis, setKpis] = useState<KpiMetrics | null>(null);
  const [loading, setLoading] = useState(true);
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

  useEffect(() => {
    let active = true;
    fetchPlatformState()
      .then((res) => {
        if (!active) return;
        setState(res.state);
        setKpis(res.kpis);
        if (res.state.transactions.length > 0) {
          setHighlightedTxId(res.state.transactions[0].id);
        }
      })
      .catch((err) => {
        if (!active) return;
        setErrorBanner(err instanceof Error ? err.message : 'Gagal memuat data platform.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleRunAgent(commodity: CommodityType) {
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
          `Agen AI menerbitkan Dual Rate Card baru (${res.transaction.id}) untuk ${res.transaction.commodity} dalam ${(
            res.auditLog.elapsedMs / 1000
          ).toFixed(1)} detik. Status: PENDING_APPROVAL.`
        );
        setActiveTab('ratecards');
      } else {
        setInfoBanner(res.auditLog.reasoningTrace);
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Gagal menjalankan pencocokan Agen AI.'
      );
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
        setInfoBanner(
          `Transaksi ${res.transaction.id} resmi DEAL! Stok petani & kuota pengepul telah dikurangi secara atomik dan jadwal pengiriman diterbitkan.`
        );
      } else {
        setInfoBanner(
          `Persetujuan ${actor === 'farmer' ? 'Petani' : 'Pengepul'} tercatat. Menunggu konfirmasi pihak lawan.`
        );
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Gagal memproses keputusan transaksi.');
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
          ? `Pengiriman ${txId} kini berstatus IN_TRANSIT.`
          : `Pengiriman ${txId} telah tiba (DELIVERED). Formulir Wajib Review Kualitas kini terbuka untuk Pengepul.`
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Gagal memperbarui status pengiriman.');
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
      setInfoBanner(
        `Ulasan kualitas untuk ${txId} tersimpan (COMPLETED_REVIEWED). Profil reputasi petani diperbarui dan akses permintaan baru pengepul kembali terbuka.`
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Gagal menyimpan ulasan kualitas.');
    } finally {
      setBusyTxId(null);
    }
  }

  async function handleSaveFuelConfig(payload: Omit<FuelConfig, 'updatedAt'>) {
    const res = await updateFuelConfig(payload);
    setState(res.state);
    setKpis(res.kpis);
  }

  async function handleResetDemo() {
    const res = await resetDemoDatabase();
    setState(res.state);
    setKpis(res.kpis);
    setHighlightedTxId(res.state.transactions[0]?.id ?? null);
  }

  function handleSelectForMap(tx: Transaction) {
    setHighlightedTxId(tx.id);
    setActiveTab('overview');
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];
  const highlightedTransaction =
    state?.transactions.find((t) => t.id === highlightedTxId) || state?.transactions[0] || null;

  function renderNavIcon(id: NavTab) {
    if (id === 'overview') return <LayoutDashboard className="w-4 h-4 shrink-0" aria-hidden="true" />;
    if (id === 'ratecards') return <FileCheck2 className="w-4 h-4 shrink-0" aria-hidden="true" />;
    if (id === 'farmer') return <Sprout className="w-4 h-4 shrink-0" aria-hidden="true" />;
    if (id === 'collector') return <Store className="w-4 h-4 shrink-0" aria-hidden="true" />;
    return <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Mandatory Demo Key Quota Banner (Google Maps Platform Section 8 Case A) */}
      {mapsQuotaReached && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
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

      <div className="flex flex-1 min-h-0">
        {/* Desktop Sidebar (256px) */}
        <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200">
          <div className="h-16 px-6 flex items-center border-b border-slate-200">
            <span className="text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap">
              TaniTera
            </span>
          </div>

          <nav className="flex-1 px-3 py-5 space-y-1" aria-label="Navigasi utama">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-emerald-50 text-emerald-900 font-semibold'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {renderNavIcon(item.id)}
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'ratecards' && (kpis?.pendingApprovalCount ?? 0) > 0 && (
                    <span className="font-mono text-xs text-amber-700 font-semibold tabular-nums">
                      {kpis?.pendingApprovalCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="p-5 border-t border-slate-200 text-xs text-slate-500 space-y-1">
            <p className="font-medium text-slate-700">Alur Matchmaking 50:50</p>
            <p className="leading-relaxed">
              Agen AI menimbang harga bersih petani, rute darat truk, dan rekam jejak kualitas sebelum persetujuan HITL.
            </p>
          </div>
        </aside>

        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 lg:hidden flex">
            <div
              className="fixed inset-0 bg-slate-900/40"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <div className="relative z-10 w-64 max-w-[80vw] bg-white h-full border-r border-slate-200 flex flex-col">
              <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200">
                <span className="text-base font-extrabold text-slate-900">TaniTera</span>
                <button
                  type="button"
                  aria-label="Tutup menu navigasi"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-2 text-slate-600 hover:text-slate-900"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="p-3 space-y-1" aria-label="Navigasi mobile">
                {NAV_ITEMS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-md ${
                      activeTab === item.id
                        ? 'bg-emerald-50 text-emerald-900 font-semibold'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {renderNavIcon(item.id)}
                    <span>{item.label}</span>
                  </button>
                ))}
              </nav>
            </div>
          </div>
        )}

        {/* Main Viewport */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Header (Breadcrumb + 1 primary CTA per SaaS contract) */}
          <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                aria-label="Buka menu navigasi"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="text-slate-400 hidden sm:inline whitespace-nowrap">TaniTera</span>
                <span className="text-slate-300 hidden sm:inline" aria-hidden="true">/</span>
                <h1 className="font-semibold text-slate-900 truncate">{currentNav.breadcrumb}</h1>
              </div>
            </div>

            <button
              type="button"
              disabled={isMatching || loading}
              onClick={() => handleRunAgent(selectedCommodity)}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
            >
              {isMatching ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>Mencocokkan...</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Jalankan Agen AI ({selectedCommodity})</span>
                  <span className="sm:hidden">Agen AI</span>
                </>
              )}
            </button>
          </header>

          {/* Content Container */}
          <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1360px] w-full mx-auto space-y-6">
            {errorBanner && (
              <div
                role="alert"
                className="bg-red-50 border border-red-200 text-red-900 rounded-lg px-4 py-3 text-xs sm:text-sm flex items-center justify-between gap-4"
              >
                <span>{errorBanner}</span>
                <button
                  type="button"
                  aria-label="Tutup pesan galat"
                  onClick={() => setErrorBanner(null)}
                  className="text-red-700 hover:text-red-950 font-semibold whitespace-nowrap"
                >
                  Tutup
                </button>
              </div>
            )}

            {infoBanner && (
              <div
                role="status"
                className="bg-emerald-50 border border-emerald-200 text-emerald-950 rounded-lg px-4 py-3 text-xs sm:text-sm flex items-center justify-between gap-4"
              >
                <span>{infoBanner}</span>
                <button
                  type="button"
                  aria-label="Tutup notifikasi"
                  onClick={() => setInfoBanner(null)}
                  className="text-emerald-800 hover:text-emerald-950 font-semibold whitespace-nowrap"
                >
                  Tutup
                </button>
              </div>
            )}

            {loading || !state || !kpis ? (
              <div className="space-y-4 py-8">
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-28 bg-white border border-slate-200 rounded-lg p-5" />
                  ))}
                </div>
                <div className="h-96 bg-white border border-slate-200 rounded-lg" />
              </div>
            ) : (
              <>
                {activeTab === 'overview' && (
                  <OverviewDashboard
                    state={state}
                    kpis={kpis}
                    selectedCommodity={selectedCommodity}
                    onSelectCommodity={setSelectedCommodity}
                    isMatching={isMatching}
                    onRunAgent={handleRunAgent}
                    highlightedTransaction={highlightedTransaction}
                    onNavigateTab={setActiveTab}
                  />
                )}

                {activeTab === 'ratecards' && (
                  <DualRateCardView
                    transactions={state.transactions}
                    reviews={state.reviews}
                    viewMode="both"
                    busyTxId={busyTxId}
                    onDecision={handleDecision}
                    onAdvanceStatus={handleAdvanceStatus}
                    onSubmitReview={handleSubmitReview}
                    onSelectForMap={handleSelectForMap}
                  />
                )}

                {activeTab === 'farmer' && (
                  <FarmerPortal
                    state={state}
                    busyTxId={busyTxId}
                    onCreateOffer={handleCreateOffer}
                    onDecision={handleDecision}
                    onAdvanceStatus={handleAdvanceStatus}
                    onSubmitReview={handleSubmitReview}
                  />
                )}

                {activeTab === 'collector' && (
                  <CollectorPortal
                    state={state}
                    busyTxId={busyTxId}
                    onCreateDemand={handleCreateDemand}
                    onDecision={handleDecision}
                    onAdvanceStatus={handleAdvanceStatus}
                    onSubmitReview={handleSubmitReview}
                  />
                )}

                {activeTab === 'audit' && (
                  <AuditAndAdminPanel
                    state={state}
                    onSaveFuelConfig={handleSaveFuelConfig}
                    onResetDemo={handleResetDemo}
                  />
                )}
              </>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
