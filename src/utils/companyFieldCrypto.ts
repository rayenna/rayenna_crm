/**
 * AES-256-GCM helpers for Company Details sensitive fields (bank account numbers).
 * Never log plaintext or ciphertext.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto'

const ALGO = 'aes-256-gcm'
const IV_LEN = 12
const TAG_LEN = 16

export class CompanyCryptoError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CompanyCryptoError'
  }
}

function resolveKey(): Buffer {
  const raw = process.env.COMPANY_FIELD_ENCRYPTION_KEY?.trim()
  if (!raw) {
    throw new CompanyCryptoError('COMPANY_FIELD_ENCRYPTION_KEY is not configured')
  }
  // Accept base64 or utf8; always derive a 32-byte key via SHA-256 for consistent length.
  let material: Buffer
  try {
    const asB64 = Buffer.from(raw, 'base64')
    material = asB64.length >= 16 ? asB64 : Buffer.from(raw, 'utf8')
  } catch {
    material = Buffer.from(raw, 'utf8')
  }
  return createHash('sha256').update(material).digest()
}

export function isCompanyEncryptionConfigured(): boolean {
  return Boolean(process.env.COMPANY_FIELD_ENCRYPTION_KEY?.trim())
}

/** Returns opaque payload: base64(iv|tag|ciphertext). */
export function encryptCompanySecret(plaintext: string): string {
  const key = resolveKey()
  const iv = randomBytes(IV_LEN)
  const cipher = createCipheriv(ALGO, key, iv)
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return Buffer.concat([iv, tag, enc]).toString('base64')
}

export function decryptCompanySecret(payload: string): string {
  const key = resolveKey()
  let buf: Buffer
  try {
    buf = Buffer.from(payload, 'base64')
  } catch {
    throw new CompanyCryptoError('Invalid encrypted payload')
  }
  if (buf.length < IV_LEN + TAG_LEN + 1) {
    throw new CompanyCryptoError('Invalid encrypted payload')
  }
  const iv = buf.subarray(0, IV_LEN)
  const tag = buf.subarray(IV_LEN, IV_LEN + TAG_LEN)
  const data = buf.subarray(IV_LEN + TAG_LEN)
  const decipher = createDecipheriv(ALGO, key, iv)
  decipher.setAuthTag(tag)
  try {
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
  } catch {
    throw new CompanyCryptoError('Decryption failed')
  }
}

export function accountNumberLast4(accountNumber: string): string {
  const digits = accountNumber.replace(/\D/g, '')
  return digits.slice(-4)
}

export function maskAccountNumber(last4: string | null | undefined): string {
  if (!last4) return '••••'
  return `••••${last4}`
}

/** Scrub accidental secret-like keys from objects before logging. */
export function scrubCompanySecrets<T extends Record<string, unknown>>(obj: T): T {
  const out = { ...obj }
  for (const k of Object.keys(out)) {
    const lower = k.toLowerCase()
    if (
      lower.includes('accountnumber') ||
      lower.includes('ciphertext') ||
      lower.includes('plaintext') ||
      lower === 'password'
    ) {
      ;(out as Record<string, unknown>)[k] = '[redacted]'
    }
  }
  return out
}
