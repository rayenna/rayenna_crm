import { describe, expect, it } from 'vitest';
import { UserRole } from '@prisma/client';
import {
  matchEquipmentMixIntent,
  matchExactChipIntent,
  matchPhraseChipIntent,
  matchSupportTicketIntent,
} from './chipIntents';
import { extractZenithDimensions, mergeDimensionsIntoIntent } from './dimensionFilters';

describe('matchExactChipIntent', () => {
  it('matches My morning Ask, playbooks, and Subsidy chase pack chips', () => {
    expect(matchExactChipIntent('My morning Ask', UserRole.SALES)?.metric).toBe('morning_brief');
    expect(matchExactChipIntent('Start my day', UserRole.ADMIN)?.metric).toBe('morning_brief');
    expect(matchExactChipIntent('Chase unpaid under-install', UserRole.SALES)?.metric).toBe(
      'guided_playbook',
    );
    expect(
      matchExactChipIntent('Chase unpaid under-install', UserRole.SALES)?.filters?.detailSlice,
    ).toBe('chase_unpaid_under_install');
    expect(matchExactChipIntent('Subsidy chase pack', UserRole.OPERATIONS)?.metric).toBe(
      'subsidy_chase_pack',
    );
    expect(matchExactChipIntent('Call list for today', UserRole.SALES)?.metric).toBe('who_to_call');
  });

  it('matches least vs most profitable customer without Claude', () => {
    const least = matchExactChipIntent('who is my least profitable customer', UserRole.MANAGEMENT);
    expect(least?.metric).toBe('top_customers_by_profit');
    expect(least?.filters?.detailSlice).toBe('least');

    const most = matchExactChipIntent('who is my most profitable customer', UserRole.ADMIN);
    expect(most?.metric).toBe('top_customers_by_profit');
    expect(most?.filters?.detailSlice).toBe('top');

    const lowest = matchExactChipIntent('Which customers have the lowest profit?', UserRole.ADMIN);
    expect(lowest?.filters?.detailSlice).toBe('least');
  });

  it('matches most/least profitable projects (not a generic project list)', () => {
    const most = matchExactChipIntent('list my most profitable projects', UserRole.MANAGEMENT);
    expect(most?.metric).toBe('top_projects_by_profit');
    expect(most?.filters?.detailSlice).toBe('top');

    const least = matchExactChipIntent('list my least profitable projects', UserRole.ADMIN);
    expect(least?.metric).toBe('top_projects_by_profit');
    expect(least?.filters?.detailSlice).toBe('least');
  });

  it('matches Management panel mix chip without Claude', () => {
    const intent = matchExactChipIntent('Which panel brands sold most?', UserRole.MANAGEMENT);
    expect(intent?.metric).toBe('panel_brand_mix');
  });

  it('matches Finance bank mix chip', () => {
    const intent = matchExactChipIntent('Which banks are financing loans?', UserRole.FINANCE);
    expect(intent?.metric).toBe('loan_bank_breakdown');
  });

  it('rejects panel mix for Sales', () => {
    expect(matchExactChipIntent('Which panel brands sold most?', UserRole.SALES)).toBeNull();
  });

  it('is case/whitespace insensitive', () => {
    const intent = matchExactChipIntent(
      '  how many customers have sbi loans?  ',
      UserRole.FINANCE,
    );
    expect(intent?.metric).toBe('availing_loan');
    expect(intent?.filters?.financingBank).toBe('SBI');
  });

  it('matches free-text inverter sold most (not panel)', () => {
    const intent = matchExactChipIntent('which inverter brand sold the most', UserRole.MANAGEMENT);
    expect(intent?.metric).toBe('inverter_brand_mix');
  });

  it('matches support tickets raised chip', () => {
    const intent = matchExactChipIntent(
      'Show me the total support tickets raised',
      UserRole.ADMIN,
    );
    expect(intent?.metric).toBe('support_tickets_summary');
  });

  it('rejects support tickets for Finance', () => {
    expect(
      matchExactChipIntent('Show me the total support tickets raised', UserRole.FINANCE),
    ).toBeNull();
  });

  it('matches P1/P2 Management chips', () => {
    expect(matchExactChipIntent('Revenue by city', UserRole.MANAGEMENT)?.metric).toBe(
      'revenue_by_city',
    );
    expect(matchExactChipIntent('Profit summary this quarter', UserRole.MANAGEMENT)?.metric).toBe(
      'profit_summary',
    );
    expect(
      matchExactChipIntent('Quarter on quarter revenue growth', UserRole.MANAGEMENT)?.metric,
    ).toBe('period_compare');
  });

  it('matches Finance unpaid invoices and payment mode', () => {
    expect(matchExactChipIntent('Unpaid invoices', UserRole.FINANCE)?.metric).toBe(
      'unpaid_invoices',
    );
    expect(matchExactChipIntent('Payment mode mix', UserRole.FINANCE)?.metric).toBe(
      'payment_mode_mix',
    );
  });

  it('matches Ops workload and AMC for Operations', () => {
    expect(matchExactChipIntent('Ops workload', UserRole.OPERATIONS)?.metric).toBe(
      'ops_workload',
    );
    expect(matchExactChipIntent('AMCs expiring', UserRole.OPERATIONS)?.metric).toBe(
      'amc_expiring',
    );
  });

  it('rejects ops workload for Finance', () => {
    expect(matchExactChipIntent('Ops workload', UserRole.FINANCE)).toBeNull();
  });
});

describe('matchSupportTicketIntent', () => {
  it('routes total raised to summary', () => {
    expect(
      matchSupportTicketIntent('Show me the total support tickets raised', UserRole.SALES)
        ?.metric,
    ).toBe('support_tickets_summary');
  });

  it('routes overdue focus', () => {
    expect(
      matchSupportTicketIntent('show overdue support tickets', UserRole.OPERATIONS)?.filters
        ?.ticketStatus,
    ).toBe('OVERDUE');
    expect(matchSupportTicketIntent('show overdue support tickets', UserRole.OPERATIONS)?.viz).toBe(
      'table',
    );
  });

  it('routes oldest open ticket to a queue table', () => {
    const intent = matchSupportTicketIntent('Who has the oldest open ticket?', UserRole.ADMIN);
    expect(intent?.viz).toBe('table');
    expect(intent?.filters?.detailSlice).toBe('oldest');
  });
});

describe('matchEquipmentMixIntent', () => {
  it('routes inverter sold-most to inverter_brand_mix', () => {
    expect(
      matchEquipmentMixIntent('which inverter brand sold the most', UserRole.ADMIN)?.metric,
    ).toBe('inverter_brand_mix');
  });

  it('routes panel sold-most to panel_brand_mix', () => {
    expect(
      matchEquipmentMixIntent('Which panel brands sold most last FY?', UserRole.ADMIN)?.metric,
    ).toBe('panel_brand_mix');
  });
});

describe('matchPhraseChipIntent', () => {
  it('salvages profit paraphrase without Claude', () => {
    expect(matchPhraseChipIntent("what's our profit?", UserRole.ADMIN)?.metric).toBe(
      'profit_summary',
    );
  });

  it('salvages ops workload and compliance paraphrases', () => {
    expect(matchPhraseChipIntent('how busy is ops', UserRole.OPERATIONS)?.metric).toBe(
      'ops_workload',
    );
    expect(matchPhraseChipIntent('KSEB backlog', UserRole.MANAGEMENT)?.metric).toBe(
      'compliance_backlog',
    );
  });

  it('salvages finance paraphrases', () => {
    expect(matchPhraseChipIntent('loan vs cash', UserRole.FINANCE)?.metric).toBe(
      'loan_vs_cash_revenue',
    );
    expect(matchPhraseChipIntent('unpaid invoices list', UserRole.FINANCE)?.metric).toBe(
      'unpaid_invoices',
    );
  });

  it('does not steal Deye inverter cohort for hub plants', () => {
    expect(
      matchPhraseChipIntent('Revenue of projects with Deye inverters', UserRole.ADMIN),
    ).toBeNull();
  });

  it('respects role gates', () => {
    expect(matchPhraseChipIntent('ops workload', UserRole.FINANCE)).toBeNull();
  });

  it('is wired through matchExactChipIntent', () => {
    expect(matchExactChipIntent('show me the profit summary please', UserRole.ADMIN)?.metric).toBe(
      'profit_summary',
    );
  });

  it('salvages under installation + not fully paid as projects list', () => {
    const intent = matchExactChipIntent(
      'List all Under Installation Projects where Payment is pending',
      UserRole.ADMIN,
    );
    expect(intent?.metric).toBe('projects_list_slice');
    expect(intent?.filters?.projectStatus).toBe('UNDER_INSTALLATION');
    expect(intent?.filters?.paymentStatus).toBe('NOT_FULLY_PAID');
    expect(
      matchPhraseChipIntent(
        'under installation where we have not received full payment',
        UserRole.MANAGEMENT,
      )?.filters?.paymentStatus,
    ).toBe('NOT_FULLY_PAID');
  });

  it('lists non-subsidy / subsidy projects without Claude', () => {
    const nonSub = matchExactChipIntent(
      'List all Non Subsidy Projects this FY',
      UserRole.ADMIN,
    );
    expect(nonSub?.metric).toBe('projects_list_slice');
    expect(nonSub?.filters?.projectType).toBe('NON_SUBSIDY');
    const sub = matchPhraseChipIntent('List all subsidy projects', UserRole.MANAGEMENT);
    expect(sub?.metric).toBe('projects_list_slice');
    expect(sub?.filters?.projectType).toBe('SUBSIDY');
    expect(
      matchExactChipIntent('Subsidy vs non-subsidy revenue', UserRole.MANAGEMENT)?.metric,
    ).toBe('revenue_by_project_type');
  });

  it('compares subsidy vs non-subsidy profitability (not YoY)', () => {
    const intent = matchExactChipIntent(
      'Compare Profitability of Subsidy versus Non Subsidy Projects for last FY',
      UserRole.ADMIN,
    );
    expect(intent?.metric).toBe('revenue_by_project_type');
    expect(intent?.insightHints).toMatch(/profitability/i);
    expect(intent?.viz).toBe('table');
  });

  it('looks up project by SL No without Claude', () => {
    const intent = matchExactChipIntent("What's the status of SL 123?", UserRole.ADMIN);
    expect(intent?.metric).toBe('project_detail_lookup');
    expect(intent?.filters?.search).toBe('SL:123');
  });

  it('matches payment timeline and feasibility pending detail lists', () => {
    expect(matchExactChipIntent('Payment timeline', UserRole.FINANCE)?.filters?.detailSlice).toBe(
      'payment_timeline',
    );
    expect(
      matchExactChipIntent('Projects with feasibility pending', UserRole.OPERATIONS)?.filters
        ?.detailSlice,
    ).toBe('feasibility_pending');
    expect(
      matchExactChipIntent('whose feasibility is pending', UserRole.ADMIN)?.filters?.detailSlice,
    ).toBe('feasibility_pending');
  });

  it('matches 550W panel listing and hub / PE / lost detail slices', () => {
    const panels = matchExactChipIntent('List projects with 550W panels', UserRole.MANAGEMENT);
    expect(panels?.metric).toBe('projects_ops_detail');
    expect(panels?.filters?.detailSlice).toBe('panel_wattage');
    expect(panels?.filters?.panelCapacityWMin).toBe(550);
    expect(matchExactChipIntent('Hub station IDs', UserRole.ADMIN)?.filters?.detailSlice).toBe(
      'hub_station_ids',
    );
    expect(matchExactChipIntent('PE missing BOM', UserRole.OPERATIONS)?.filters?.detailSlice).toBe(
      'pe_missing_bom',
    );
    expect(matchExactChipIntent('Lost deal details', UserRole.MANAGEMENT)?.filters?.detailSlice).toBe(
      'lost_detail',
    );
  });

  it('does not treat show Solis ID as a customer-name lookup', () => {
    const intent = matchExactChipIntent('Show Solis IDs', UserRole.ADMIN);
    expect(intent?.metric).toBe('projects_ops_detail');
    expect(intent?.filters?.detailSlice).toBe('hub_station_ids');
    expect(intent?.filters?.search).toBeUndefined();
  });

  it('matches customer detail and profitability compares', () => {
    expect(matchExactChipIntent('Customer details for Ramesh', UserRole.ADMIN)?.metric).toBe(
      'customer_detail_lookup',
    );
    expect(matchExactChipIntent('DCR vs Non-DCR profitability', UserRole.MANAGEMENT)?.metric).toBe(
      'panel_type_mix',
    );
    expect(matchExactChipIntent('Compare bank profitability', UserRole.FINANCE)?.metric).toBe(
      'loan_bank_breakdown',
    );
    expect(matchExactChipIntent('City profitability', UserRole.ADMIN)?.insightHints).toMatch(
      /profit/i,
    );
    expect(
      matchExactChipIntent('Salesperson profitability', UserRole.MANAGEMENT)?.metric,
    ).toBe('revenue_by_salesperson');
  });

  it('lists customers by city', () => {
    const intent = matchExactChipIntent('List customers in Kochi', UserRole.ADMIN);
    expect(intent?.metric).toBe('customers_list_slice');
    expect(intent?.filters?.city).toMatch(/kochi/i);
  });

  it('lists Lost deals with active PE proposals instead of bucket counts', () => {
    const exact = matchExactChipIntent(
      'List the Lost Deals that have Active Proposals in Proposal Engine',
      UserRole.ADMIN,
    );
    expect(exact?.metric).toBe('projects_list_slice');
    expect(exact?.filters).toEqual({ projectStatus: 'LOST', peBucket: 'active' });
    const paraphrasedQ = 'Show lost deals with active PE proposals';
    const paraphrased = matchExactChipIntent(paraphrasedQ, UserRole.SALES);
    expect(paraphrased?.metric).toBe('projects_list_slice');
    const merged = mergeDimensionsIntoIntent(
      paraphrased!,
      extractZenithDimensions(paraphrasedQ),
    );
    expect(merged.filters?.projectStatus).toBe('LOST');
    expect(merged.filters?.peBucket).toBe('active');
  });

  it('lists any-stage deals with PE Ready or Draft', () => {
    const exact = matchExactChipIntent(
      'List the Deals in (any stage) that have Active (PE Ready / Draft) proposals in Proposal engine',
      UserRole.MANAGEMENT,
    );
    expect(exact?.metric).toBe('projects_list_slice');
    expect(exact?.filters).toEqual({ peBucket: 'active' });
    const chip = matchExactChipIntent(
      'List deals with PE Ready or Draft proposals',
      UserRole.ADMIN,
    );
    expect(chip?.filters?.peBucket).toBe('active');
    expect(chip?.filters?.projectStatus).toBeUndefined();
  });

  it('lists PE Ready / Draft projects instead of bucket counts', () => {
    expect(matchExactChipIntent('Show PE Ready projects', UserRole.ADMIN)?.filters?.peBucket).toBe(
      'proposal-ready',
    );
    expect(matchExactChipIntent('Show PE Draft projects', UserRole.SALES)?.filters?.peBucket).toBe(
      'draft',
    );
    expect(matchExactChipIntent('What is my Proposal Engine status?', UserRole.ADMIN)?.metric).toBe(
      'proposal_engine_buckets',
    );
  });

  it('does not steal Go-to module phrases as analytics chips', () => {
    expect(matchExactChipIntent('Open Chart Builder', UserRole.ADMIN)).toBeNull();
    expect(matchExactChipIntent('Open About', UserRole.ADMIN)).toBeNull();
    expect(matchExactChipIntent('Open Tally Export', UserRole.ADMIN)).toBeNull();
    expect(matchExactChipIntent('Open Proposal Engine', UserRole.ADMIN)).toBeNull();
  });
});
