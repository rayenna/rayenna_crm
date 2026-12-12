import { afterEach, describe, expect, it } from 'vitest'
import {
  accountNumberLast4,
  decryptCompanySecret,
  encryptCompanySecret,
  isCompanyEncryptionConfigured,
  maskAccountNumber,
  scrubCompanySecrets,
} from './companyFieldCrypto'

const PREV = process.env.COMPANY_FIELD_ENCRYPTION_KEY

afterEach(() => {
  if (PREV === undefined) delete process.env.COMPANY_FIELD_ENCRYPTION_KEY
  else process.env.COMPANY_FIELD_ENCRYPTION_KEY = PREV
})

describe('companyFieldCrypto', () => {
  it('round-trips plaintext', () => {
    process.env.COMPANY_FIELD_ENCRYPTION_KEY = 'test-company-key-for-vitest-only'
    const cipher = encryptCompanySecret('123456789012')
    expect(cipher).not.toContain('123456789012')
    expect(decryptCompanySecret(cipher)).toBe('123456789012')
  })

  it('reports configuration', () => {
    delete process.env.COMPANY_FIELD_ENCRYPTION_KEY
    expect(isCompanyEncryptionConfigured()).toBe(false)
    process.env.COMPANY_FIELD_ENCRYPTION_KEY = 'x'
    expect(isCompanyEncryptionConfigured()).toBe(true)
  })

  it('masks last4', () => {
    expect(accountNumberLast4('924020063493172')).toBe('3172')
    expect(maskAccountNumber('3172')).toBe('••••3172')
  })

  it('scrubs secret-like keys', () => {
    const scrubbed = scrubCompanySecrets({
      accountNumber: 'secret',
      accountNumberCiphertext: 'abc',
      name: 'ok',
    })
    expect(scrubbed.accountNumber).toBe('[redacted]')
    expect(scrubbed.accountNumberCiphertext).toBe('[redacted]')
    expect(scrubbed.name).toBe('ok')
  })
})
