/** Indian company identifier validators for Company Details master data. */

export function normalizeIdentifier(value: string | null | undefined): string {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
}

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/
export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/
export const TAN_REGEX = /^[A-Z]{4}[0-9]{5}[A-Z]$/
export const CIN_REGEX = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/
export const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/
export const PIN_REGEX = /^[1-9][0-9]{5}$/
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
/** Allows +91, spaces, dashes; 10–15 digits after stripping non-digits. */
export const PHONE_LOOSE_REGEX = /^\+?[\d\s\-()]{8,20}$/

export type FieldValidation = { ok: true; value: string } | { ok: false; error: string }

export function validatePan(raw: string | null | undefined, required = false): FieldValidation {
  const value = normalizeIdentifier(raw)
  if (!value) return required ? { ok: false, error: 'PAN is required' } : { ok: true, value: '' }
  if (!PAN_REGEX.test(value)) return { ok: false, error: 'PAN must be 10 characters (AAAAA9999A)' }
  return { ok: true, value }
}

export function validateTan(raw: string | null | undefined, required = false): FieldValidation {
  const value = normalizeIdentifier(raw)
  if (!value) return required ? { ok: false, error: 'TAN is required' } : { ok: true, value: '' }
  if (!TAN_REGEX.test(value)) return { ok: false, error: 'TAN must be 10 characters (AAAA99999A)' }
  return { ok: true, value }
}

export function validateCin(raw: string | null | undefined, required = false): FieldValidation {
  const value = normalizeIdentifier(raw)
  if (!value) return required ? { ok: false, error: 'CIN is required' } : { ok: true, value: '' }
  if (value.length !== 21 || !CIN_REGEX.test(value)) {
    return { ok: false, error: 'CIN must be 21 characters (e.g. U43222KL2024PTC089060)' }
  }
  return { ok: true, value }
}

export function validateIfsc(raw: string | null | undefined, required = false): FieldValidation {
  const value = normalizeIdentifier(raw)
  if (!value) return required ? { ok: false, error: 'IFSC is required' } : { ok: true, value: '' }
  if (!IFSC_REGEX.test(value)) return { ok: false, error: 'IFSC must be 11 characters (AAAA0XXXXXX)' }
  return { ok: true, value }
}

export function validatePin(raw: string | null | undefined, required = false): FieldValidation {
  const value = String(raw ?? '').trim()
  if (!value) return required ? { ok: false, error: 'PIN is required' } : { ok: true, value: '' }
  if (!PIN_REGEX.test(value)) return { ok: false, error: 'PIN must be 6 digits' }
  return { ok: true, value }
}

export function validateEmail(raw: string | null | undefined, required = false): FieldValidation {
  const value = String(raw ?? '').trim().toLowerCase()
  if (!value) return required ? { ok: false, error: 'Email is required' } : { ok: true, value: '' }
  if (!EMAIL_REGEX.test(value)) return { ok: false, error: 'Invalid email format' }
  return { ok: true, value }
}

export function validatePhone(raw: string | null | undefined, required = false): FieldValidation {
  const value = String(raw ?? '').trim()
  if (!value) return required ? { ok: false, error: 'Phone is required' } : { ok: true, value: '' }
  if (!PHONE_LOOSE_REGEX.test(value)) return { ok: false, error: 'Invalid phone format' }
  const digits = value.replace(/\D/g, '')
  if (digits.length < 10 || digits.length > 15) {
    return { ok: false, error: 'Phone must have 10–15 digits' }
  }
  return { ok: true, value }
}

export function validateGstin(
  raw: string | null | undefined,
  opts: { required?: boolean; stateCode?: string | null; pan?: string | null } = {},
): FieldValidation {
  const value = normalizeIdentifier(raw)
  if (!value) {
    return opts.required ? { ok: false, error: 'GSTIN is required' } : { ok: true, value: '' }
  }
  if (value.length !== 15 || !GSTIN_REGEX.test(value)) {
    return { ok: false, error: 'GSTIN must be 15 characters matching the GST format' }
  }
  const stateFromGstin = value.slice(0, 2)
  const panFromGstin = value.slice(2, 12)
  if (opts.stateCode != null && String(opts.stateCode).trim() !== '') {
    const sc = String(opts.stateCode).trim().padStart(2, '0')
    if (stateFromGstin !== sc) {
      return { ok: false, error: `GSTIN state code (${stateFromGstin}) must match address state code (${sc})` }
    }
  }
  if (opts.pan != null && String(opts.pan).trim() !== '') {
    const pan = normalizeIdentifier(opts.pan)
    if (panFromGstin !== pan) {
      return { ok: false, error: 'GSTIN characters 3–12 must match PAN' }
    }
  }
  return { ok: true, value }
}

export function validateStateCode(raw: string | null | undefined, required = false): FieldValidation {
  const value = String(raw ?? '').trim()
  if (!value) return required ? { ok: false, error: 'State code is required' } : { ok: true, value: '' }
  if (!/^[0-9]{1,2}$/.test(value)) return { ok: false, error: 'State code must be 1–2 digits' }
  return { ok: true, value: value.padStart(2, '0') }
}

/** Digits-only account number check (length); never returns the number in errors. */
export function validateAccountNumber(raw: string | null | undefined, required = false): FieldValidation {
  const value = String(raw ?? '').trim().replace(/\s+/g, '')
  if (!value) return required ? { ok: false, error: 'Account number is required' } : { ok: true, value: '' }
  if (!/^\d{9,18}$/.test(value)) {
    return { ok: false, error: 'Account number must be 9–18 digits' }
  }
  return { ok: true, value }
}
