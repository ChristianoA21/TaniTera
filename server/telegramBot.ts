import { dbLock, loadDatabase, saveDatabase } from './store.ts';
import { toPublicUser } from './auth.ts';
import { processAssistantMessage } from './chatAssistant.ts';

export type TelegramTransportMode = 'simulation' | 'polling' | 'webhook';

export interface TelegramUpdate {
  update_id?: number;
  message?: {
    message_id?: number;
    text?: string;
    chat?: { id?: number | string };
    from?: { username?: string; first_name?: string };
  };
}

export interface TelegramTransportStatus {
  configured: boolean;
  mode: TelegramTransportMode;
  pollingActive: boolean;
  webhookUrl: string | null;
  suggestedWebhookUrl: string | null;
  lastPollAt: string | null;
  lastError: string | null;
  processedUpdates: number;
}

const POLL_TIMEOUT_SECONDS = 25;
const RETRY_BACKOFF_MS = 5000;

let mode: TelegramTransportMode = 'simulation';
let pollingActive = false;
let pollingAbortController: AbortController | null = null;
let webhookUrl: string | null = null;
let lastPollAt: string | null = null;
let lastError: string | null = null;
let updateOffset = 0;
let processedUpdates = 0;
let pollingLoopPromise: Promise<void> | null = null;

function getBotToken(): string {
  return process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
}

function getWebhookSecret(): string {
  return process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || '';
}

/**
 * Checks whether a hostname points to localhost or private/link-local networks
 * so webhook setup rejects non-public URLs and avoids SSRF/misconfiguration.
 */
function isPrivateOrLocalHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

/**
 * Normalizes and validates a public HTTPS Telegram webhook URL ending in /api/telegram/webhook.
 */
export function resolveWebhookUrl(inputUrl?: string): { url: string | null; error?: string } {
  const raw = (inputUrl ?? process.env.APP_URL ?? '').trim();
  if (!raw || raw === 'MY_APP_URL') {
    return {
      url: null,
      error: 'APP_URL belum dikonfigurasi. Isi URL HTTPS publik aplikasi terlebih dahulu.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { url: null, error: 'Format URL webhook tidak valid.' };
  }

  if (parsed.protocol !== 'https:') {
    return {
      url: null,
      error: 'Telegram mewajibkan URL webhook menggunakan HTTPS.',
    };
  }

  if (isPrivateOrLocalHost(parsed.hostname)) {
    return {
      url: null,
      error:
        'URL lokal/privat tidak dapat menerima webhook Telegram. Gunakan mode Long Polling untuk lokal/preview.',
    };
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  const finalPath = normalizedPath.endsWith('/api/telegram/webhook')
    ? normalizedPath
    : `${normalizedPath}/api/telegram/webhook`;

  return { url: `${parsed.origin}${finalPath}` };
}

function sanitizeTelegramError(err: unknown, fallback: string): string {
  const token = getBotToken();
  const msg = err instanceof Error ? err.message : fallback;
  return token ? msg.replaceAll(token, '[REDACTED]') : msg;
}

async function callTelegramApi<T = unknown>(
  method: string,
  payload?: Record<string, unknown>,
  signal?: AbortSignal
): Promise<{ ok: boolean; result?: T; description?: string; error_code?: number }> {
  const token = getBotToken();
  if (!token) {
    return { ok: false, description: 'TELEGRAM_BOT_TOKEN belum dikonfigurasi.' };
  }

  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: payload ? 'POST' : 'GET',
    headers: payload ? { 'Content-Type': 'application/json' } : undefined,
    body: payload ? JSON.stringify(payload) : undefined,
    signal,
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    result?: T;
    description?: string;
    error_code?: number;
  };
  return {
    ok: Boolean(data.ok),
    result: data.result,
    description: data.description,
    error_code: data.error_code ?? (res.ok ? undefined : res.status),
  };
}

export async function sendTelegramReply(chatId: string, text: string): Promise<void> {
  if (!getBotToken()) return;
  try {
    await callTelegramApi('sendMessage', { chat_id: chatId, text });
  } catch {
    // Non-fatal: chat and cashflow records are already persisted locally
  }
}

/**
 * Shared update processor used identically by both /api/telegram/webhook
 * and the Long Polling (getUpdates) fallback loop.
 */
export async function handleTelegramUpdate(update: TelegramUpdate): Promise<{
  ok: boolean;
  ignored?: boolean;
  linked?: boolean;
  ownerId?: string;
  recorded?: boolean;
  error?: string;
}> {
  const message = update?.message;
  const text = typeof message?.text === 'string' ? message.text.trim() : '';
  const chatId = message?.chat?.id !== undefined ? String(message.chat.id) : '';
  const username =
    typeof message?.from?.username === 'string' ? message.from.username : undefined;

  if (!chatId || !text) {
    return { ok: true, ignored: true };
  }

  // Handle /start <LINK_CODE>
  const startMatch = text.match(/^\/start\s+([A-Z0-9-]+)$/i);
  if (startMatch) {
    const code = startMatch[1].toUpperCase();
    const linkedResult = await dbLock.runExclusive(() => {
      const db = loadDatabase();
      const link = db.telegramLinks.find((l) => l.linkCode.toUpperCase() === code);
      if (!link) return null;
      link.linked = true;
      link.telegramChatId = chatId;
      link.telegramUsername = username || `chat_${chatId.slice(-4)}`;
      link.linkedAt = new Date().toISOString();
      saveDatabase(db);
      return { ...link };
    });

    if (!linkedResult) {
      await sendTelegramReply(
        chatId,
        'Kode tautan tidak ditemukan. Silakan salin kode terbaru dari menu Chat AI di aplikasi TaniTera.'
      );
      return { ok: true, linked: false };
    }

    await sendTelegramReply(
      chatId,
      `Akun TaniTera "${linkedResult.ownerName}" berhasil ditautkan! Kirim pesan seperti "Beli pupuk 150rb" atau "Jual cabai 50kg total 1.5jt" untuk mencatat otomatis.`
    );
    return { ok: true, linked: true, ownerId: linkedResult.ownerId };
  }

  // Find linked account by chatId
  const db = loadDatabase();
  const link = db.telegramLinks.find((l) => l.linked && l.telegramChatId === chatId);
  if (!link) {
    await sendTelegramReply(
      chatId,
      'Akun Anda belum ditautkan. Kirim perintah: /start KODE_TAUTAN dari menu Chat AI TaniTera.'
    );
    return { ok: true, linked: false };
  }

  const userRecord = db.users.find((u) => (u.linkedEntityId || u.id) === link.ownerId);
  if (!userRecord) {
    return { ok: true, error: 'Akun terkait tidak ditemukan.' };
  }

  const turn = await processAssistantMessage({
    user: toPublicUser(userRecord),
    text,
    source: 'telegram',
  });
  await sendTelegramReply(chatId, turn.assistantMessage.content);
  processedUpdates += 1;
  return { ok: true, recorded: Boolean(turn.recordedEntry) };
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });
}

async function runPollingLoop(controller: AbortController): Promise<void> {
  while (!controller.signal.aborted) {
    try {
      const res = await callTelegramApi<TelegramUpdate[]>(
        'getUpdates',
        {
          offset: updateOffset,
          timeout: POLL_TIMEOUT_SECONDS,
          allowed_updates: ['message'],
        },
        controller.signal
      );

      if (controller.signal.aborted) break;

      if (!res.ok) {
        if (res.error_code === 409) {
          lastError =
            'Konflik 409: Webhook masih aktif di Telegram. Hapus webhook atau gunakan mode Webhook.';
          console.warn(`[Telegram] ${lastError}`);
          pollingActive = false;
          mode = 'webhook';
          break;
        }
        lastError = res.description || `getUpdates gagal (kode ${res.error_code ?? 'unknown'})`;
        await delay(RETRY_BACKOFF_MS, controller.signal);
        continue;
      }

      lastPollAt = new Date().toISOString();
      lastError = null;

      const updates = Array.isArray(res.result) ? res.result : [];
      for (const update of updates) {
        if (typeof update.update_id === 'number') {
          updateOffset = Math.max(updateOffset, update.update_id + 1);
        }
        try {
          await handleTelegramUpdate(update);
        } catch (err) {
          lastError = sanitizeTelegramError(err, 'Gagal memproses pesan dari getUpdates.');
        }
      }
    } catch (err) {
      if (controller.signal.aborted) break;
      lastError = sanitizeTelegramError(err, 'Koneksi Long Polling Telegram terputus sementara.');
      await delay(RETRY_BACKOFF_MS, controller.signal);
    }
  }
  pollingActive = false;
}

export function stopTelegramPolling(): void {
  if (pollingAbortController) {
    pollingAbortController.abort();
    pollingAbortController = null;
  }
  pollingActive = false;
}

export async function startTelegramPolling(options?: {
  deleteExistingWebhook?: boolean;
}): Promise<{ ok: boolean; status: TelegramTransportStatus; error?: string }> {
  if (!getBotToken()) {
    mode = 'simulation';
    pollingActive = false;
    return {
      ok: false,
      status: getTelegramTransportStatus(),
      error: 'TELEGRAM_BOT_TOKEN belum dikonfigurasi di environment server.',
    };
  }

  if (options?.deleteExistingWebhook) {
    try {
      const del = await callTelegramApi('deleteWebhook', { drop_pending_updates: false });
      if (!del.ok) {
        return {
          ok: false,
          status: getTelegramTransportStatus(),
          error: del.description || 'Gagal menghapus webhook lama sebelum mengaktifkan Long Polling.',
        };
      }
      webhookUrl = null;
    } catch (err) {
      return {
        ok: false,
        status: getTelegramTransportStatus(),
        error: sanitizeTelegramError(err, 'Gagal menghubungi Telegram API untuk deleteWebhook.'),
      };
    }
  }

  if (pollingActive) {
    mode = 'polling';
    return { ok: true, status: getTelegramTransportStatus() };
  }

  stopTelegramPolling();
  const controller = new AbortController();
  pollingAbortController = controller;
  pollingActive = true;
  mode = 'polling';
  lastError = null;

  pollingLoopPromise = runPollingLoop(controller).finally(() => {
    if (pollingAbortController === controller) {
      pollingAbortController = null;
      pollingLoopPromise = null;
    }
  });

  console.log('[Telegram] Long Polling (getUpdates) fallback aktif.');
  return { ok: true, status: getTelegramTransportStatus() };
}

/**
 * Registers /api/telegram/webhook with Telegram Bot API and stops Long Polling on success.
 */
export async function setupTelegramWebhook(customUrl?: string): Promise<{
  ok: boolean;
  status: TelegramTransportStatus;
  description?: string;
  error?: string;
}> {
  if (!getBotToken()) {
    return {
      ok: false,
      status: getTelegramTransportStatus(),
      error: 'TELEGRAM_BOT_TOKEN belum dikonfigurasi di environment server.',
    };
  }

  const resolved = resolveWebhookUrl(customUrl);
  if (!resolved.url) {
    return {
      ok: false,
      status: getTelegramTransportStatus(),
      error: resolved.error,
    };
  }

  const secret = getWebhookSecret();
  const payload: Record<string, unknown> = {
    url: resolved.url,
    allowed_updates: ['message'],
  };
  if (secret) {
    payload.secret_token = secret;
  }

  try {
    const res = await callTelegramApi('setWebhook', payload);
    if (!res.ok) {
      lastError = res.description || 'Telegram menolak pendaftaran webhook.';
      return {
        ok: false,
        status: getTelegramTransportStatus(),
        error: lastError,
      };
    }

    stopTelegramPolling();
    webhookUrl = resolved.url;
    mode = 'webhook';
    lastError = null;
    console.log(`[Telegram] Webhook berhasil didaftarkan ke ${resolved.url}`);

    return {
      ok: true,
      description: res.description || 'Webhook Telegram berhasil didaftarkan.',
      status: getTelegramTransportStatus(),
    };
  } catch (err) {
    const msg = sanitizeTelegramError(err, 'Gagal menghubungi Telegram API saat mendaftarkan webhook.');
    lastError = msg;
    return {
      ok: false,
      status: getTelegramTransportStatus(),
      error: msg,
    };
  }
}

export function getTelegramTransportStatus(): TelegramTransportStatus {
  const suggested = resolveWebhookUrl();
  return {
    configured: Boolean(getBotToken()),
    mode: getBotToken() ? mode : 'simulation',
    pollingActive: Boolean(getBotToken()) && pollingActive,
    webhookUrl,
    suggestedWebhookUrl: suggested.url,
    lastPollAt,
    lastError,
    processedUpdates,
  };
}

/**
 * Boot initializer:
 * - No TELEGRAM_BOT_TOKEN -> simulation mode (no outbound polling).
 * - TELEGRAM_MODE=polling -> forces Long Polling (getUpdates).
 * - TELEGRAM_MODE=webhook -> stays in webhook mode without starting polling.
 * - Default ('auto') -> inspects getWebhookInfo(); starts Long Polling fallback if no webhook URL is active.
 */
export async function initializeTelegramTransport(): Promise<void> {
  if (!getBotToken()) {
    mode = 'simulation';
    return;
  }

  const configuredMode = (process.env.TELEGRAM_MODE || 'auto').trim().toLowerCase();
  if (configuredMode === 'polling') {
    await startTelegramPolling({ deleteExistingWebhook: true });
    return;
  }

  if (configuredMode === 'webhook') {
    mode = 'webhook';
    webhookUrl = resolveWebhookUrl().url;
    return;
  }

  // 'auto': check existing webhook before falling back to Long Polling
  try {
    const info = await callTelegramApi<{ url?: string }>('getWebhookInfo');
    const existingUrl = info.ok && typeof info.result?.url === 'string' ? info.result.url.trim() : '';
    if (existingUrl) {
      webhookUrl = existingUrl;
      mode = 'webhook';
      console.log(`[Telegram] Webhook aktif terdeteksi (${existingUrl}); mode Webhook digunakan.`);
      return;
    }
  } catch (err) {
    lastError = sanitizeTelegramError(err, 'Gagal memeriksa getWebhookInfo saat startup.');
  }

  await startTelegramPolling({ deleteExistingWebhook: false });
}

export function getActivePollingPromise(): Promise<void> | null {
  return pollingLoopPromise;
}
