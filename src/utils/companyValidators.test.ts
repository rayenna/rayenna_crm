import { describe, expect, it } from 'vitest'
import {
  normalizeIdentifier,
  validateAccountNumber,
  validateCin,
  validateGstin,
  validateIfsc,
  validatePan,
  validatePin,
  validateTan,
  validateEmail,
  validatePhone,
} from './companyValidators'

describe('normalizeIdentifier', () => {
  it('trims and uppercases', () => {
    expect(normalizeIdentifier('  aancr8677a ')).toBe('AANCR8677A')
  })
})

describe('validatePan', () => {
  it('accepts valid PAN', () => {
    expect(validatePan('aancr8677a')).toEqual({ ok: true, value: 'AANCR8677A' })
  })
  it('rejects bad PAN', () => {
    expect(validatePan('ABC').ok).toBe(false)
  })
})

describe('validateTan', () => {
  it('accepts CHNR05290F', () => {
    expect(validateTan('chnr05290f')).toEqual({ ok: true, value: 'CHNR05290F' })
  })
})

describe('validateCin', () => {
  it('accepts Rayenna CIN', () => {
    expect(validateCin('U43222KL2024PTC089060').ok).toBe(true)
  })
  it('rejects short CIN', () => {
    expect(validateCin('U123').ok).toBe(false)
  })
})

describe('validateIfsc', () => {
  it('accepts UTIB0000827', () => {
    expect(validateIfsc('utib0000827')).toEqual({ ok: true, value: 'UTIB0000827' })
  })
})

describe('validatePin', () => {
  it('accepts 682019', () => {
    expect(validatePin('682019').ok).toBe(true)
  })
  it('rejects leading zero PIN', () => {
    expect(validatePin('012345').ok).toBe(false)
  })
})

describe('validateGstin', () => {
  it('accepts Rayenna GSTIN with matching state and PAN', () => {
    const r = validateGstin('32AANCR8677A1Z6', { stateCode: '32', pan: 'AANCR8677A' })
    expect(r).toEqual({ ok: true, value: '32AANCR8677A1Z6' })
  })
  it('rejects GSTIN when state code mismatches', () => {
    const r = validateGstin('32AANCR8677A1Z6', { stateCode: '27' })
    expect(r.ok).toBe(false)
  })
  it('rejects GSTIN when PAN mismatches', () => {
    const r = validateGstin('32AANCR8677A1Z6', { pan: 'AAAAA9999A' })
    expect(r.ok).toBe(false)
  })
})

describe('validateEmail / validatePhone', () => {
  it('validates email', () => {
    expect(validateEmail('sales@rayenna.energy').ok).toBe(true)
    expect(validateEmail('nope').ok).toBe(false)
  })
  it('validates phone', () => {
    expect(validatePhone('+91 7907 369 304').ok).toBe(true)
    expect(validatePhone('123').ok).toBe(false)
  })
})

describe('validateAccountNumber', () => {
  it('accepts digit account numbers without echoing them in errors', () => {
    expect(validateAccountNumber('123456789012').ok).toBe(true)
    const bad = validateAccountNumber('abc')
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.error).not.toMatch(/abc/)
  })
})
