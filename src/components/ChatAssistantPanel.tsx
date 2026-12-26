import { FormEvent, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import { AuthUser } from '../domain/types';
import { formatIDR } from '../domain/matchmaking';
import {
  ChatStateEnvelope,
  deleteCashflowEntry,
  fetchChatState,
  regenerateTelegramCode,
  sendChatMessage,
  setupTelegramWebhook,
  simulateTelegramMessage,
  startTelegramPolling,
} from '../services/api';

interface ChatAssistantPanelProps {
  user: AuthUser;
}

const FARMER_PROMPTS = [
  'Modal cabai saya 24rb/kg, panen 3 hari lagi, cocok jual berapa?',
  'Beli pupuk 150rb',
  'Jual cabai 50kg total 1.5jt',
];

const COLLECTOR_PROMPTS = [
  'Bandingkan harga cabai sekarang dengan riwayat saya',
  'Kapan waktu pas beli bawang merah?',
  'Bayar solar 200rb',
];

const SOURCE_LABELS: Record<'web_chat' | 'telegram' | 'transaction', string> = {
  web_chat: 'Web',
  telegram: 'Telegram',
  transaction: 'Transaksi',
};

export function ChatAssistantPanel({ user }: ChatAssistantPanelProps) {
  const [data, setData] = useState<ChatStateEnvelope | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);

  const [showTelegram, setShowTelegram] = useState(false);
  const [simText, setSimText] = useState(
    user.role === 'farmer' ? 'Beli pupuk 150rb' : 'Bayar solar 200rb'
  );
  const [simulating, setSimulating] = useState(false);
  const [regenBusy, setRegenBusy] = useState(false);
  const [modeBusy, setModeBusy] = useState<'webhook' | 'polling' | null>(null);
  const [copied, setCopied] = useState(false);

  const [showLedger, setShowLedger] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchChatState()
      .then((res) => {
        if (!active) return;
        setData(res);
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat asisten AI.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user.id]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [data?.messages.length]);

  async function handleSend(textToSend?: string) {
    const clean = (textToSend ?? inputText).trim();
    if (!clean || !data) return;
    setErrorMsg(null);
    setNotice(null);
    setSending(true);
    if (!textToSend) setInputText('');
    try {
      const res = await sendChatMessage(clean);
      setData((prev) =>
        prev
          ? {
              ...prev,
              messages: res.messages,
              cashflowEntries: res.cashflowEntries,
              monthlySummary: res.monthlySummary,
            }
          : prev
      );
      if (res.recordedEntry) {
        setNotice(
          `Catatan ${res.recordedEntry.type === 'income' ? 'pemasukan' : 'pengeluaran'} ${formatIDR(res.recordedEntry.amountIdr)} otomatis disimpan (${res.recordedEntry.category}).`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengirim pesan.');
    } finally {
      setSending(false);
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    void handleSend();
  }

  async function handleSimulateTelegram(e: FormEvent) {
    e.preventDefault();
    if (!simText.trim()) return;
    setErrorMsg(null);
    setNotice(null);
    setSimulating(true);
    try {
      const res = await simulateTelegramMessage(simText.trim());
      setData((prev) =>
        prev
          ? {
              ...prev,
              messages: res.messages,
              cashflowEntries: res.cashflowEntries,
              monthlySummary: res.monthlySummary,
              telegramLink: res.telegramLink || prev.telegramLink,
            }
          : prev
      );
      setNotice(
        res.recordedEntry
          ? `Pesan Telegram disinkronkan & mencatat ${formatIDR(res.recordedEntry.amountIdr)} ke buku kas.`
          : 'Pesan Telegram disinkronkan ke riwayat chat web.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mensimulasikan pesan Telegram.');
    } finally {
      setSimulating(false);
    }
  }

  async function handleRegenerateCode() {
    setRegenBusy(true);
    setErrorMsg(null);
    try {
      const res = await regenerateTelegramCode();
      setData((prev) => (prev ? { ...prev, telegramLink: res.telegramLink } : prev));
      setNotice('Kode tautan Telegram baru berhasil dibuat.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui kode.');
    } finally {
      setRegenBusy(false);
    }
  }

  async function handleCopyCode(code: string) {
    try {
      await navigator.clipboard.writeText(`/start ${code}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setNotice(`Salin perintah ini di Telegram: /start ${code}`);
    }
  }

  async function handleSetupWebhook() {
    setModeBusy('webhook');
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await setupTelegramWebhook();
      setData((prev) =>
        prev
          ? { ...prev, telegramStatus: res.telegramStatus, telegramBotConfigured: res.telegramStatus.configured }
          : prev
      );
      setNotice(
        res.description ||
          `Webhook Telegram berhasil didaftarkan ke ${res.telegramStatus.webhookUrl || 'APP_URL'}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mendaftarkan webhook Telegram.');
    } finally {
      setModeBusy(null);
    }
  }

  async function handleStartPolling() {
    setModeBusy('polling');
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await startTelegramPolling(true);
      setData((prev) =>
        prev
          ? { ...prev, telegramStatus: res.telegramStatus, telegramBotConfigured: res.telegramStatus.configured }
          : prev
      );
      setNotice('Mode Long Polling (getUpdates) aktif sebagai fallback lokal/preview.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengaktifkan Long Polling Telegram.');
    } finally {
      setModeBusy(null);
    }
  }

  async function handleDeleteEntry(id: string) {
    setDeletingId(id);
    setErrorMsg(null);
    try {
      const res = await deleteCashflowEntry(id);
      setData((prev) =>
        prev
          ? {
              ...prev,
              cashflowEntries: res.cashflowEntries,
              monthlySummary: res.monthlySummary,
            }
          : prev
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus catatan kas.');
    } finally {
      setDeletingId(null);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-20 bg-white border border-slate-200 rounded-lg" />
        <div className="h-80 bg-white border border-slate-200 rounded-lg" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-lg p-5 text-sm text-red-900">
        {errorMsg || 'Data asisten AI belum tersedia.'}
      </div>
    );
  }

  const quickPrompts = user.role === 'farmer' ? FARMER_PROMPTS : COLLECTOR_PROMPTS;
  const { monthlySummary } = data;

  return (
    <div className="space-y-6">
      {/* Header + Inline Monthly Cashflow Strip */}
      <section className="space-y-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Asisten AI Keuangan &amp; Harga
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {user.role === 'farmer'
              ? 'Tanya rekomendasi harga jual wajar Jawa Barat atau catat pemasukan & pengeluaran harian.'
              : 'Bandingkan harga petani Jawa Barat per 1 kg, waktu beli terbaik, dan catat pengeluaran bulanan.'}
          </p>
        </div>

        <div
          aria-label="Rekap kas bulan ini"
          className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-white border border-slate-200 rounded-lg px-5 py-4"
        >
          <div>
            <p className="text-xs text-slate-500">Pemasukan ({monthlySummary.monthKey})</p>
            <p className="text-xl font-bold font-mono text-emerald-800 mt-0.5 tabular-nums">
              {formatIDR(monthlySummary.totalIncomeIdr)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Pengeluaran ({monthlySummary.monthKey})</p>
            <p className="text-xl font-bold font-mono text-slate-900 mt-0.5 tabular-nums">
              {formatIDR(monthlySummary.totalExpenseIdr)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Selisih Bersih</p>
            <p
              className={`text-xl font-bold font-mono mt-0.5 tabular-nums ${
                monthlySummary.netCashflowIdr >= 0 ? 'text-emerald-800' : 'text-red-700'
              }`}
            >
              {formatIDR(monthlySummary.netCashflowIdr)}
            </p>
          </div>
        </div>
      </section>

      {errorMsg && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900">
          {errorMsg}
        </div>
      )}

      {notice && (
        <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-950">
          {notice}
        </div>
      )}

      {/* Collector Historical Comparison Table */}
      {user.role === 'collector' && data.priceComparisons.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Komparasi Harga Petani Jawa Barat (per 1 kg)
            </h2>
            <span className="text-xs text-slate-500">vs Riwayat Pembelian Anda</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Komoditas</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Termurah</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Rata-rata</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Riwayat Anda</th>
                  <th className="py-2.5 px-4">Rekomendasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {data.priceComparisons.map((row) => (
                  <tr key={row.commodity}>
                    <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {row.commodity}
                      {row.isLowestEver && (
                        <span className="ml-2 text-emerald-700 font-semibold">Termurah!</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-800 whitespace-nowrap">
                      {formatIDR(row.currentLowestPricePerKg)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatIDR(row.currentAveragePricePerKg)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {row.historicalAvgPricePerKg !== null ? formatIDR(row.historicalAvgPricePerKg) : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{row.recommendation}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Main Chat Panel */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50/60">
          <span className="text-sm font-semibold text-slate-900">Ruang Konsultasi &amp; Catat Cepat</span>
          <span className="text-xs text-slate-500">
            {data.messages.length} pesan
          </span>
        </div>

        <div className="p-5 space-y-3 max-h-[360px] overflow-y-auto">
          {data.messages.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-6">
              Mulai obrolan atau klik salah satu contoh pertanyaan di bawah.
            </p>
          ) : (
            data.messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[85%] sm:max-w-[75%] rounded-lg px-4 py-2.5 text-sm leading-relaxed whitespace-pre-line ${
                      isUser
                        ? 'bg-emerald-700 text-white'
                        : 'bg-slate-100 text-slate-900'
                    }`}
                  >
                    {msg.content}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 px-1 flex items-center gap-1.5">
                    <span>{isUser ? 'Anda' : 'Asisten TaniTera'}</span>
                    {msg.source === 'telegram' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-sky-700 font-medium">via Telegram</span>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        <div className="px-5 pt-3 pb-4 border-t border-slate-100 space-y-3 bg-slate-50/40">
          <div className="flex flex-wrap gap-2">
            {quickPrompts.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={sending}
                onClick={() => void handleSend(prompt)}
                className="text-left text-xs px-3 py-1.5 bg-white border border-slate-200 hover:border-emerald-400 hover:text-emerald-900 text-slate-600 rounded-md transition-colors disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>

          <form onSubmit={handleFormSubmit} className="flex gap-2">
            <label htmlFor="chat-input" className="sr-only">
              Tulis pesan untuk asisten AI
            </label>
            <input
              id="chat-input"
              type="text"
              value={inputText}
              disabled={sending}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={
                user.role === 'farmer'
                  ? 'Contoh: Beli pupuk 150rb atau tanya harga jual cabai...'
                  : 'Contoh: Bayar solar 200rb atau bandingkan harga bawang...'
              }
              className="flex-1 min-w-0 px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <button
              type="submit"
              disabled={sending || !inputText.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {sending ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Kirim</span>
            </button>
          </form>
        </div>
      </section>

      {/* Collapsible Telegram Sync Card */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <button
          type="button"
          aria-expanded={showTelegram}
          onClick={() => setShowTelegram((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors"
        >
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Integrasi Telegram</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {data.telegramLink.linked
                ? `Terhubung (@${data.telegramLink.telegramUsername || 'telegram'})`
                : 'Belum terhubung'}{' '}
              ·{' '}
              {data.telegramStatus.mode === 'webhook'
                ? 'Mode Webhook'
                : data.telegramStatus.mode === 'polling'
                  ? 'Mode Long Polling'
                  : 'Mode Simulasi'}
            </p>
          </div>
          {showTelegram ? (
            <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
          )}
        </button>

        {showTelegram && (
          <div className="px-5 pb-5 pt-4 border-t border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 rounded-md px-4 py-3">
              <div>
                <p className="text-xs text-slate-500">Kode Tautan Akun</p>
                <p className="font-mono text-base font-bold text-slate-900 tracking-wide mt-0.5">
                  {data.telegramLink.linkCode}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyCode(data.telegramLink.linkCode)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  {copied ? 'Tersalin' : 'Salin /start'}
                </button>
                <button
                  type="button"
                  disabled={regenBusy}
                  onClick={() => void handleRegenerateCode()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${regenBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
                  Kode Baru
                </button>
              </div>
            </div>

            <div className="rounded-md border border-slate-200 px-4 py-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-800">
                  Koneksi Bot:{' '}
                  <span className="text-slate-600 font-normal">
                    {data.telegramStatus.mode === 'webhook'
                      ? 'Webhook HTTPS'
                      : data.telegramStatus.mode === 'polling'
                        ? 'Long Polling (getUpdates)'
                        : 'Simulasi (token bot belum diisi)'}
                  </span>
                </span>
                {data.telegramStatus.processedUpdates > 0 && (
                  <span className="font-mono text-slate-500 tabular-nums">
                    {data.telegramStatus.processedUpdates} pesan diproses
                  </span>
                )}
              </div>

              {data.telegramStatus.webhookUrl && (
                <p className="text-[11px] font-mono text-slate-500 break-all">
                  Endpoint: {data.telegramStatus.webhookUrl}
                </p>
              )}

              {data.telegramStatus.lastError && (
                <p className="text-[11px] text-amber-800">{data.telegramStatus.lastError}</p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={modeBusy !== null || !data.telegramStatus.configured}
                  onClick={() => void handleSetupWebhook()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  {modeBusy === 'webhook' && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  Daftarkan Webhook
                </button>
                <button
                  type="button"
                  disabled={modeBusy !== null || !data.telegramStatus.configured}
                  onClick={() => void handleStartPolling()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  {modeBusy === 'polling' && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  Aktifkan Long Polling
                </button>
              </div>

              {!data.telegramStatus.configured && (
                <p className="text-[11px] text-slate-500">
                  Isi <span className="font-mono">TELEGRAM_BOT_TOKEN</span> di Secrets server untuk mengaktifkan Long Polling otomatis di lokal/preview atau pendaftaran webhook HTTPS.
                </p>
              )}
            </div>

            <form onSubmit={handleSimulateTelegram} className="space-y-2">
              <label htmlFor="telegram-sim-input" className="block text-xs font-medium text-slate-700">
                Uji Simulasi Pesan Telegram
              </label>
              <div className="flex gap-2">
                <input
                  id="telegram-sim-input"
                  type="text"
                  value={simText}
                  disabled={simulating}
                  onChange={(e) => setSimText(e.target.value)}
                  className="flex-1 min-w-0 px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <button
                  type="submit"
                  disabled={simulating || !simText.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {simulating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : null}
                  <span>Kirim via Telegram</span>
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Pesan masuk dari bot Telegram (atau simulator ini) langsung tersinkron ke ruang chat dan buku kas di atas.
              </p>
            </form>
          </div>
        )}
      </section>

      {/* Collapsible Cashflow Ledger */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <button
          type="button"
          aria-expanded={showLedger}
          onClick={() => setShowLedger((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors"
        >
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Riwayat Catatan Kas ({data.cashflowEntries.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Otomatis tercatat dari chat web, Telegram, dan transaksi yang disetujui.
            </p>
          </div>
          {showLedger ? (
            <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
          )}
        </button>

        {showLedger && (
          <div className="border-t border-slate-200 overflow-x-auto">
            {data.cashflowEntries.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                Belum ada catatan kas. Coba ketik &ldquo;Beli pupuk 150rb&rdquo; di kolom chat.
              </p>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4 whitespace-nowrap">Tanggal</th>
                    <th className="py-2.5 px-4">Keterangan</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Sumber</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Nominal</th>
                    <th className="py-2.5 px-3 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {data.cashflowEntries.map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-2.5 px-4 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                        {entry.date}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{entry.description}</div>
                        <div className="text-slate-500 mt-0.5">{entry.category}</div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                        {SOURCE_LABELS[entry.source]}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          entry.type === 'income' ? 'text-emerald-800' : 'text-slate-900'
                        }`}
                      >
                        {entry.type === 'income' ? '+' : '-'} {formatIDR(entry.amountIdr)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          aria-label={`Hapus catatan ${entry.description}`}
                          disabled={deletingId === entry.id}
                          onClick={() => void handleDeleteEntry(entry.id)}
                          className="p-1 text-slate-400 hover:text-red-700 disabled:opacity-40"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
