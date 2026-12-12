import { describe, expect, it } from 'vitest'
import {
  COMPANY_CONTEXT_FALLBACK,
  accountDetailRows,
  attachCompanyContextToProposalView,
  mapApiCompanyContext,
  setCompanyContextCache,
} from './companyContext'

describe('companyContext PE integration', () => {
  it('maps CRM context with full account number for customer-facing proposals', () => {
    const mapped = mapApiCompanyContext({
      legalName: 'RAYENNA ENERGY PRIVATE LIMITED',
      gstin: '32AANCR8677A1Z6',
      registeredAddressFull: 'Kochi',
      contact: {
        mainPhone: '+91 7907 369 304',
        salesEmail: 'sales@rayenna.energy',
        website: 'www.rayennaenergy.com',
      },
      bank: {
        holderName: 'RAYENNA ENERGY PRIVATE LIMITED',
        accountType: 'CURRENT',
        bankName: 'Axis Bank Limited',
        accountNumber: '123456789012',
        accountNumberMasked: '••••9012',
        accountNumberLast4: '9012',
        ifsc: 'UTIB0000827',
      },
      signatory: { name: 'Sales Team' },
      placeholders: {
        'company.legal_name': 'RAYENNA ENERGY PRIVATE LIMITED',
        'company.gstin': '32AANCR8677A1Z6',
        'bank.account_number': '123456789012',
        'bank.ifsc': 'UTIB0000827',
      },
    })
    setCompanyContextCache(mapped)
    const rows = accountDetailRows(mapped)
    expect(rows.find((r) => r.key === 'account-name')?.value).toContain('RAYENNA')
    expect(rows.find((r) => r.key === 'account-ifsc')?.value).toBe('UTIB0000827')
    expect(rows.find((r) => r.key === 'account-number')?.value).toBe('123456789012')
    expect(JSON.stringify(rows)).not.toContain('••••')
    expect(mapped.placeholders['company.gstin']).toBe('32AANCR8677A1Z6')
  })

  it('does not treat CRM mask as the proposal account number', () => {
    const mapped = mapApiCompanyContext({
      bank: {
        accountNumberMasked: '••••3172',
        accountNumberLast4: '3172',
        ifsc: 'UTIB0000827',
      },
    })
    expect(mapped.bankAccountNumber).toBe('')
    expect(accountDetailRows(mapped).find((r) => r.key === 'account-number')?.value).toBe('—')
  })

  it('fallback never fabricates a full account number', () => {
    const rows = accountDetailRows(COMPANY_CONTEXT_FALLBACK)
    expect(rows.find((r) => r.key === 'account-number')?.value).toBe('—')
    expect(JSON.stringify(COMPANY_CONTEXT_FALLBACK)).not.toContain('924020063493172')
  })

  it('snapshots company context onto proposalView', () => {
    const mapped = mapApiCompanyContext({
      legalName: 'RAYENNA ENERGY PRIVATE LIMITED',
      gstin: '32AANCR8677A1Z6',
    })
    setCompanyContextCache(mapped)
    const view = attachCompanyContextToProposalView({ refNumber: 'X' }, mapped)
    expect(view.refNumber).toBe('X')
    expect((view.companyContext as { legalName?: string })?.legalName).toBe(
      'RAYENNA ENERGY PRIVATE LIMITED',
    )
  })
})
