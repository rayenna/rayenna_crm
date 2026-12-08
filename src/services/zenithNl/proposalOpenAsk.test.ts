import { describe, expect, it } from 'vitest';
import { UserRole } from '@prisma/client';
import { getAskCustomerDisplayName } from '../../utils/customerRecord';
import { matchExactChipIntent } from './chipIntents';
import { matchProjectDetailLookupIntent } from './projectDetailAsk';
import { extractProposalOpenName, matchProposalOpenIntent } from './proposalOpenAsk';
import { bestNameSimilarity, isConfidentNameMatch, rankNameMatches } from './nameFuzzy';

describe('extractProposalOpenName', () => {
  it('strips open/proposal chrome and possessives', () => {
    expect(extractProposalOpenName('open Ahmed Unni proposal')).toBe('ahmed unni');
    expect(extractProposalOpenName("Open AhmedUnni's proposal")).toBe('ahmedunni');
    expect(extractProposalOpenName('open Rosa sujas proposal')).toBe('rosa sujas');
  });
});

describe('matchProposalOpenIntent', () => {
  it('maps open name proposal asks', () => {
    const intent = matchProposalOpenIntent('open Ahmed Unni proposal', UserRole.ADMIN);
    expect(intent?.metric).toBe('proposal_open_lookup');
    expect(intent?.filters?.search).toBe('ahmed unni');
  });

  it('maps possessive name-first proposal asks', () => {
    expect(
      matchProposalOpenIntent("Open AhmedUnni's proposal", UserRole.SALES)?.filters?.search,
    ).toBe('ahmedunni');
  });

  it('maps SL proposal opens', () => {
    expect(
      matchProposalOpenIntent('Open proposal for SL 42', UserRole.ADMIN)?.filters?.search,
    ).toBe('SL:42');
  });

  it('is preferred by chip matcher over project detail', () => {
    const intent = matchExactChipIntent('open Ahmed Unni proposal', UserRole.ADMIN);
    expect(intent?.metric).toBe('proposal_open_lookup');
    expect(intent?.filters?.search).toBe('ahmed unni');
  });
});

describe('project detail does not steal proposal opens', () => {
  it('returns null for open … proposal', () => {
    expect(matchProjectDetailLookupIntent('open Ahmed Unni proposal', UserRole.ADMIN)).toBeNull();
    expect(
      matchProjectDetailLookupIntent("Open AhmedUnni's proposal", UserRole.MANAGEMENT),
    ).toBeNull();
  });
});

describe('commercial proposal open display + nearest neighbour', () => {
  it('labels Sukyo Mahikari by company, not contact firstName JIJI', () => {
    const label = getAskCustomerDisplayName({
      customerType: 'COMMERCIAL',
      companyName: 'SUKYO MAHIKARI',
      customerName: 'SUKYO MAHIKARI',
      prefix: 'Mr.',
      firstName: 'JIJI',
    });
    expect(label).toMatch(/SUKYO MAHIKARI/i);
    expect(label).toMatch(/JIJI/i);
    expect(label.startsWith('Mr. JIJI')).toBe(false);
  });

  it('ranks Sukyo Mahikari above unrelated names for the query', () => {
    const ranked = rankNameMatches(
      'sukyo mahikari',
      [
        {
          customerType: 'COMMERCIAL',
          companyName: 'SUKYO MAHIKARI',
          customerName: 'SUKYO MAHIKARI',
          firstName: 'JIJI',
          prefix: 'Mr.',
        },
        {
          customerType: 'RESIDENTIAL',
          companyName: null,
          customerName: 'SESSY ANTONY',
          firstName: 'SESSY',
          prefix: 'Mr.',
        },
      ],
      (c) => getAskCustomerDisplayName(c),
      {
        getNames: (c) => [c.customerName, c.companyName, c.firstName, getAskCustomerDisplayName(c)],
      },
    );
    expect(ranked[0]?.name.toLowerCase()).toContain('sukyo');
    expect(isConfidentNameMatch(ranked)).toBe(true);
    expect(bestNameSimilarity('sukyo mahikari', ['SUKYO MAHIKARI', 'JIJI']).name).toBe(
      'SUKYO MAHIKARI',
    );
  });
});
