import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveWebhookUrl } from './telegramBot';

test('resolveWebhookUrl appends /api/telegram/webhook for valid HTTPS public URLs', () => {
  const r1 = resolveWebhookUrl('https://tanitera.example.com');
  assert.equal(r1.url, 'https://tanitera.example.com/api/telegram/webhook');

  const r2 = resolveWebhookUrl('https://tanitera.example.com/');
  assert.equal(r2.url, 'https://tanitera.example.com/api/telegram/webhook');

  const r3 = resolveWebhookUrl('https://tanitera.example.com/api/telegram/webhook');
  assert.equal(r3.url, 'https://tanitera.example.com/api/telegram/webhook');
});

test('resolveWebhookUrl rejects HTTP, localhost, private IPv4, and placeholder URLs', () => {
  assert.equal(resolveWebhookUrl('http://tanitera.example.com').url, null);
  assert.equal(resolveWebhookUrl('https://localhost:3000').url, null);
  assert.equal(resolveWebhookUrl('https://127.0.0.1:3000').url, null);
  assert.equal(resolveWebhookUrl('https://10.0.0.5').url, null);
  assert.equal(resolveWebhookUrl('https://192.168.1.10').url, null);
  assert.equal(resolveWebhookUrl('MY_APP_URL').url, null);
  assert.equal(resolveWebhookUrl('').url, null);
});
