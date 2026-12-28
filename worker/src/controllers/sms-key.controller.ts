import { Env, SmsKeyData } from '../types'
import { jsonResponse } from '../utils/response'
import { getJSON, putJSON } from '../services/kv.service'

// ====== Key of the bank-SMS auto-sync link ======
// The link is pasted into iOS Shortcuts, so it carries its own key. The key is derived, not stored:
// the page can show the same link at any time and nothing is written until the user replaces it.

/** Links made before the key existed (only `userId`) work until this moment */
export const LEGACY_SMS_LINK_UNTIL = Date.parse('2027-01-11T23:59:59+07:00')

const KEY_FORMAT = /^fns_[0-9a-f]{32}$/
const SALT_KEY = (userId: string) => `users/${userId}/sms-key`

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

/** `salt` is empty until the user replaces the link for the first time */
async function deriveKey(userId: string, salt: string, env: Env): Promise<string> {
  const encoder = new TextEncoder()
  const secret = await crypto.subtle.importKey(
    'raw',
    encoder.encode(env.JWT_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const mac = await crypto.subtle.sign('HMAC', secret, encoder.encode(`sms-key:${userId}:${salt}`))
  return 'fns_' + toHex(new Uint8Array(mac)).slice(0, 32)
}

/** Compares without stopping at the first difference. Both sides have the length of KEY_FORMAT. */
function sameKey(a: string, b: string): boolean {
  let diff = a.length ^ b.length
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export async function handleGetSmsKey(userId: string, env: Env): Promise<Response> {
  const record = await getJSON<SmsKeyData>(env.SMART_NOTE_KV, SALT_KEY(userId))
  return jsonResponse({ success: true, data: { key: await deriveKey(userId, record?.salt ?? '', env) } })
}

/** Makes a new key. The old link, with or without a key, stops working once KV has caught up (~60 s). */
export async function handleReplaceSmsKey(userId: string, env: Env): Promise<Response> {
  const record: SmsKeyData = {
    salt: toHex(crypto.getRandomValues(new Uint8Array(16))),
    replacedAt: new Date().toISOString()
  }
  await putJSON(env.SMART_NOTE_KV, SALT_KEY(userId), record)
  return jsonResponse({ success: true, data: { key: await deriveKey(userId, record.salt, env) } })
}

/** Used when the account is deleted */
export async function deleteSmsKey(userId: string, env: Env): Promise<void> {
  await env.SMART_NOTE_KV.delete(SALT_KEY(userId))
}

/** Who sent this SMS request: `legacy` is a link from before the key existed. Null means refuse. */
export async function authorizeSmsWebhook(
  userId: string,
  request: Request,
  env: Env
): Promise<'ok' | 'legacy' | null> {
  const query = new URL(request.url).searchParams

  const secret = request.headers.get('X-Webhook-Secret') || query.get('secret')
  if (env.TELEGRAM_WEBHOOK_SECRET && secret === env.TELEGRAM_WEBHOOK_SECRET) return 'ok'

  // A key that is present but wrong never falls back to the old kind of link
  if (query.has('key')) {
    const key = query.get('key') || ''
    if (!KEY_FORMAT.test(key)) return null
    const record = await getJSON<SmsKeyData>(env.SMART_NOTE_KV, SALT_KEY(userId))
    return sameKey(key, await deriveKey(userId, record?.salt ?? '', env)) ? 'ok' : null
  }

  if (Date.now() > LEGACY_SMS_LINK_UNTIL) return null
  // Replacing the link also retires the one without a key
  const replaced = await getJSON<SmsKeyData>(env.SMART_NOTE_KV, SALT_KEY(userId))
  return replaced ? null : 'legacy'
}
