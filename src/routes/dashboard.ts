import express, { Request, Response } from 'express';
import {
  UserRole,
  ProjectStatus,
  ProjectType,
  LeadStatus,
  ProjectStage,
  LeadSource,
  PaymentStatus,
  Prisma,
  InstallationStatus,
  LostReason,
  SupportTicketStatus,
  SupportTicketSource,
} from '@prisma/client';
import prisma from '../prisma';
import { authenticate } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { istMonthBoundsForFyMonth } from '../utils/istCalendar';
import {
  aggregateProjectsByCustomerType,
  formatCustomerTypeForExplorer,
  withChartPercentages,
} from '../utils/customerTypeCharts';
import { loadLifecycleBrandGaps } from '../utils/lifecycleBrandGaps';
import { loadDataSenseGaps } from '../utils/dataSense';
import { isSupportTicketOverdue } from '../utils/supportTicketQueue';
import { runZenithNlQuery } from '../services/zenithNlQueryService';
import { resolveAskDateFilter } from '../services/zenithNl/relativeDates';
import { parsePeriodCompare } from '../services/zenithNl/periodCompare';
import { parseZenithNlPriorFilters } from '../services/zenithNl/priorFilters';
import { listUserAskHistory, persistUserAskHistory } from '../services/zenithNl/askHistory';
import {
  getUserAskPreferences,
  mergeFavoriteAskChips,
  upsertUserAskPreferences,
  type AskDefaultPeriod,
  isAskDefaultPeriod,
} from '../services/zenithNl/askPreferences';
import { playbookAsksForRole } from '../services/zenithNl/guidedPlaybooks';
import { loadLiveAskBook } from '../services/zenithNl/askExampleLive';
import { moreQuestionsForRole, suggestedQuestionsForRole } from '../services/zenithNl/catalog';
import { logZenithAskEvent } from '../utils/auditLogger';
import { countFromStatusGroupBy } from '../utils/dashboardStatusCounts';
import {
  loadPeArtifactFlagSets,
  peArtifactFlagsForProject,
  peDocumentStatusFromFlags,
} from '../utils/peProjectArtifactFlags';
import {
  buildLostDealsExcelBuffer,
  buildLostDealsPdfBuffer,
  buildLostDealsPptxBuffer,
  lostDealsExportBasename,
  type LostDealsExportPayload,
} from '../utils/lostDealsExport';

const router = express.Router();

// Quarter definition: Q1 Apr-Jun, Q2 Jul-Sep, Q3 Oct-Dec, Q4 Jan-Mar
const QUARTER_TO_MONTHS: Record<string, string[]> = {
  Q1: ['04', '05', '06'],
  Q2: ['07', '08', '09'],
  Q3: ['10', '11', '12'],
  Q4: ['01', '02', '03'],
};

/** e.g. "2024-25" -> "2023-24", "2024-2025" -> "2023-2024" */
function getPreviousFY(fy: string): string {
  const s = String(fy).trim();
  const twoDigit = s.match(/^(\d{4})-(\d{2})$/);
  if (twoDigit) {
    const start = parseInt(twoDigit[1], 10);
    const end = parseInt(twoDigit[2], 10);
    return `${start - 1}-${String(end - 1).padStart(2, '0')}`;
  }
  const fourDigit = s.match(/^(\d{4})-(\d{4})$/);
  if (fourDigit) {
    const start = parseInt(fourDigit[1], 10);
    const end = parseInt(fourDigit[2], 10);
    return `${start - 1}-${end - 1}`;
  }
  return '';
}

// Helper function to apply FY, Quarter and Month filters to project queries (dashboard tiles only)
function applyDateFilters(
  baseWhere: any,
  fyFilters: string[],
  monthFilters: string[],
  quarterFilters: string[] = []
): any {
  let where = { ...baseWhere };

  // Apply FY filter
  if (fyFilters.length > 0) {
    where.year = { in: fyFilters };
  }

  // Month/Quarter filter only applies if exactly one FY is selected
  if (fyFilters.length === 1) {
    let effectiveMonthFilters: string[] = [];

    if (quarterFilters.length > 0) {
      const quarterMonths = new Set<string>();
      quarterFilters.forEach((q) => {
        const months = QUARTER_TO_MONTHS[q];
        if (months) months.forEach((m) => quarterMonths.add(m));
      });
      if (monthFilters.length > 0) {
        // Both quarter and month selected: use intersection
        effectiveMonthFilters = monthFilters.filter((m) => quarterMonths.has(m));
      } else {
        effectiveMonthFilters = Array.from(quarterMonths);
      }
    } else {
      effectiveMonthFilters = monthFilters;
    }

    if (effectiveMonthFilters.length > 0) {
      const fy = fyFilters[0];
      const yearMatch = fy.match(/(\d{4})/);
      if (yearMatch) {
        const startYear = parseInt(yearMatch[1]);
        const dateFilters: any[] = [];

        // Use confirmationDate only – must match Projects API for tile counts to match Projects page
        effectiveMonthFilters.forEach((month) => {
          const monthNum = parseInt(month);
          const { start: startDate, end: endDate } = istMonthBoundsForFyMonth(startYear, monthNum);
          dateFilters.push({
            confirmationDate: { gte: startDate, lte: endDate },
          });
        });

        if (dateFilters.length > 0) {
          where.AND = [
            ...(where.AND || []),
            { OR: dateFilters },
          ];
        }
      }
    }
  }

  return where;
}

// Helper function to create revenue filter (excludes Leads, Site Survey, and Proposal stages)
function getRevenueWhere(baseWhere: any): any {
  // Extract AND conditions from baseWhere if they exist
  const baseAndConditions = baseWhere.AND || [];
  // Remove AND from baseWhere to avoid duplication
  const { AND, ...baseWhereWithoutAnd } = baseWhere;
  
  // Build revenue filter: Only include confirmed/completed projects
  // Exclude LEAD status (already excluded by projectStatus filter)
  // Exclude SURVEY and PROPOSAL stages
  // Note: We exclude null projectStage only for Lead status projects, but since we're already
  // filtering by status CONFIRMED/COMPLETED, null projectStage is allowed (confirmed orders may not have stage set)
  const revenueFilter: any = {
    ...baseWhereWithoutAnd,
    projectCost: { not: null },
    projectStatus: {
      in: [
        ProjectStatus.CONFIRMED,
        ProjectStatus.UNDER_INSTALLATION,
        ProjectStatus.COMPLETED,
        ProjectStatus.COMPLETED_SUBSIDY_CREDITED,
      ],
    },
  };

  // Exclude SURVEY and PROPOSAL stages
  // Allow null projectStage (confirmed orders may not have stage set)
  // Prisma notIn doesn't handle null well, so we use OR to explicitly include null
  const stageCondition = {
    OR: [
      { projectStage: null }, // Include null stages
      { projectStage: { notIn: [ProjectStage.SURVEY, ProjectStage.PROPOSAL] } }, // Exclude Survey and Proposal
    ],
  };

  // Combine all conditions
  if (baseAndConditions.length > 0) {
    revenueFilter.AND = [...baseAndConditions, stageCondition];
  } else {
    revenueFilter.AND = [stageCondition];
  }

  return revenueFilter;
}

// Pipeline = all projects except LOST with projectCost (same as tiles)
function getPipelineWhere(baseWhere: any): any {
  return {
    ...baseWhere,
    projectCost: { not: null },
    projectStatus: { not: ProjectStatus.LOST },
  };
}

/** Same slice as open pipeline tiles (used when appending previous FY pipeline). */
const DASHBOARD_PIPELINE_WHERE_BASE = {
  projectCost: { not: null },
  projectStatus: { not: ProjectStatus.LOST },
} as const;

/** Lost ₹ for conversion: prefer projectCost; fall back to legacy lostRevenue. */
function lostOrderValueOf(p: { projectCost: number | null; lostRevenue: number | null }): number {
  const cost = p.projectCost != null ? Number(p.projectCost) : 0;
  const legacy = p.lostRevenue != null ? Number(p.lostRevenue) : 0;
  if (Number.isFinite(cost) && cost > 0) return cost;
  if (Number.isFinite(legacy) && legacy > 0) return legacy;
  return 0;
}

async function loadLostOrderValueRows(where: Prisma.ProjectWhereInput) {
  return prisma.project.findMany({
    where: { ...where, projectStatus: ProjectStatus.LOST },
    select: { year: true, projectCost: true, lostRevenue: true },
  });
}

function sumLostOrderValue(rows: { projectCost: number | null; lostRevenue: number | null }[]): number {
  return rows.reduce((s, p) => s + lostOrderValueOf(p), 0);
}

function lostOrderValueByYear(
  rows: { year: string; projectCost: number | null; lostRevenue: number | null }[],
): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of rows) {
    m.set(p.year, (m.get(p.year) ?? 0) + lostOrderValueOf(p));
  }
  return m;
}

type ProjectValueProfitFYRow = {
  fy: string;
  totalProjectValue: number;
  totalProfit: number;
  totalCapacity?: number;
  totalPipeline?: number;
  lostOrderValue?: number;
};

type PreviousYearSamePeriodPayload = {
  totalCapacity: number;
  totalPipeline: number;
  totalRevenue: number;
  totalProfit: number;
  /** Non-lost pipeline (all stages except Lost) — conversion YoY, not the narrower survey/proposal YoY pipeline. */
  conversionPipeline: number;
  lostOrderValue: number;
};

/**
 * When exactly one FY is filtered, append the prior FY row so charts match across roles (YoY context).
 * `baseWhereForPreviousFY` scopes Sales to their projects via { salespersonId } when needed.
 */
async function appendPreviousFYToProjectValueProfitByFY(
  fyFilters: string[],
  rows: ProjectValueProfitFYRow[],
  baseWhereForPreviousFY: Record<string, unknown>,
  mode: 'full' | 'revenueProfitOnly'
): Promise<ProjectValueProfitFYRow[]> {
  if (fyFilters.length !== 1) return rows;
  const previousFY = getPreviousFY(fyFilters[0]!);
  if (!previousFY || rows.some((r) => r.fy === previousFY)) return rows;

  const wherePrev = applyDateFilters(baseWhereForPreviousFY as any, [previousFY], [], []);
  const revenueWherePrev = getRevenueWhere(wherePrev);
  const pipelineWherePrev = { ...wherePrev, ...DASHBOARD_PIPELINE_WHERE_BASE };

  if (mode === 'full') {
    const [prevRev, prevProfit, prevCap, prevPipe, prevLostRows] = await Promise.all([
      prisma.project.aggregate({ where: revenueWherePrev, _sum: { projectCost: true } }),
      prisma.project.aggregate({
        where: { ...revenueWherePrev, grossProfit: { not: null } },
        _sum: { grossProfit: true },
      }),
      prisma.project.aggregate({
        where: { ...revenueWherePrev, systemCapacity: { not: null } },
        _sum: { systemCapacity: true },
      }),
      prisma.project.aggregate({ where: pipelineWherePrev, _sum: { projectCost: true } }),
      loadLostOrderValueRows(wherePrev),
    ]);
    return [
      ...rows,
      {
        fy: previousFY,
        totalProjectValue: prevRev._sum.projectCost || 0,
        totalProfit: prevProfit._sum.grossProfit || 0,
        totalCapacity: prevCap._sum.systemCapacity || 0,
        totalPipeline: prevPipe._sum.projectCost || 0,
        lostOrderValue: sumLostOrderValue(prevLostRows),
      },
    ].sort((a, b) => String(a.fy).localeCompare(String(b.fy)));
  }

  const [prevRev, prevProfit] = await Promise.all([
    prisma.project.aggregate({ where: revenueWherePrev, _sum: { projectCost: true } }),
    prisma.project.aggregate({
      where: { ...revenueWherePrev, grossProfit: { not: null } },
      _sum: { grossProfit: true },
    }),
  ]);
  return [
    ...rows,
    {
      fy: previousFY,
      totalProjectValue: prevRev._sum.projectCost || 0,
      totalProfit: prevProfit._sum.grossProfit || 0,
    },
  ].sort((a, b) => String(a.fy).localeCompare(String(b.fy)));
}

// Execution order and labels for Projects by Stage chart (Lost excluded from chart in all views).
// SUBMITTED_FOR_SUBSIDY is omitted — stage is not used in CRM workflow; counts still exist in DB but are not shown here.
const PROJECT_STATUS_ORDER: ProjectStatus[] = [
  ProjectStatus.LEAD,
  ProjectStatus.SITE_SURVEY,
  ProjectStatus.PROPOSAL,
  ProjectStatus.CONFIRMED,
  ProjectStatus.UNDER_INSTALLATION,
  ProjectStatus.COMPLETED,
  ProjectStatus.COMPLETED_SUBSIDY_CREDITED,
];

const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  [ProjectStatus.LEAD]: 'Lead',
  [ProjectStatus.SITE_SURVEY]: 'Site Survey',
  [ProjectStatus.PROPOSAL]: 'Proposal',
  [ProjectStatus.CONFIRMED]: 'Confirmed Order',
  [ProjectStatus.UNDER_INSTALLATION]: 'Under Installation',
  [ProjectStatus.SUBMITTED_FOR_SUBSIDY]: 'Submitted for Subsidy',
  [ProjectStatus.COMPLETED]: 'Completed',
  [ProjectStatus.COMPLETED_SUBSIDY_CREDITED]: 'Completed - Subsidy Credited',
  [ProjectStatus.LOST]: 'Lost',
};

function buildProjectsByStatus(countByStatus: { status: ProjectStatus; _count: number }[]): { status: string; statusLabel: string; count: number }[] {
  const map = new Map(countByStatus.map((r) => [r.status, r._count]));
  return PROJECT_STATUS_ORDER.map((status) => ({
    status,
    statusLabel: PROJECT_STATUS_LABELS[status] || status,
    count: map.get(status) || 0,
  }));
}

/** Lead source display label — must match pipelineByLeadSource / Zenith charts. */
function formatLeadSourceForExplorer(ls: LeadSource | null | undefined): string {
  if (ls == null) return 'Unknown';
  switch (ls) {
    case LeadSource.WEBSITE:
      return 'Website';
    case LeadSource.REFERRAL:
      return 'Referral';
    case LeadSource.GOOGLE:
      return 'Google';
    case LeadSource.CHANNEL_PARTNER:
      return 'Channel Partner';
    case LeadSource.DIGITAL_MARKETING:
      return 'Digital Marketing';
    case LeadSource.SALES:
      return 'Sales';
    case LeadSource.MANAGEMENT_CONNECT:
      return 'Management Connect';
    case LeadSource.OTHER:
      return 'Other';
    default:
      return String(ls);
  }
}


/** Max projects scanned for Zenith funnel avg-days and explorer batch. */
const ZENITH_FUNNEL_METRICS_PROJECT_CAP = 2000;

/** Lightweight project rows for Zenith chart drill-down + revenue forecast (same FY/date scope as dashboard). */
async function loadZenithExplorerProjects(where: Prisma.ProjectWhereInput) {
  const rows = await prisma.project.findMany({
    where,
    select: {
      id: true,
      slNo: true,
      projectCost: true,
      projectStatus: true,
      projectStage: true,
      leadSource: true,
      type: true,
      year: true,
      systemCapacity: true,
      roofType: true,
      panelBrand: true,
      inverterBrand: true,
      paymentStatus: true,
      balanceAmount: true,
      expectedCommissioningDate: true,
      updatedAt: true,
      stageEnteredAt: true,
      confirmationDate: true,
      salesProbability: true,
      createdAt: true,
      advanceReceived: true,
      grossProfit: true,
      projectRemarks: { orderBy: { createdAt: 'desc' as const }, take: 1, select: { createdAt: true } },
      availingLoan: true,
      financingBank: true,
      salespersonId: true,
      salesperson: { select: { name: true } },
      customer: { select: { firstName: true, customerName: true, customerType: true } },
    },
    take: ZENITH_FUNNEL_METRICS_PROJECT_CAP,
    orderBy: { updatedAt: 'desc' },
  });
  return rows.map((p) => ({
    id: p.id,
    project_serial_number: p.slNo,
    projectStatus: p.projectStatus,
    /** Raw enum for drill-down parity with `getRevenueWhere` / `getPipelineWhere`. */
    project_stage: p.projectStage ?? null,
    has_deal_value: p.projectCost != null && Number(p.projectCost) !== 0,
    stageLabel: PROJECT_STATUS_LABELS[p.projectStatus] || String(p.projectStatus),
    deal_value: p.projectCost ?? 0,
    sales_probability: p.salesProbability ?? null,
    lead_source: formatLeadSourceForExplorer(p.leadSource),
    customer_segment: formatCustomerTypeForExplorer(p.customer?.customerType),
    financial_year: p.year,
    assigned_to_id: p.salespersonId ?? null,
    assigned_to_name: p.salesperson?.name?.trim() || 'Unassigned',
    updated_at: p.updatedAt.toISOString(),
    /** Leaderboard period gate: stage transition time (preferred over updatedAt, which moves on any edit). */
    stage_entered_at: p.stageEnteredAt?.toISOString() ?? null,
    confirmation_date: p.confirmationDate?.toISOString() ?? null,
    created_at: p.createdAt.toISOString(),
    advance_received: p.advanceReceived != null ? Number(p.advanceReceived) : 0,
    balance_amount: p.balanceAmount != null ? Number(p.balanceAmount) : null,
    expected_close_date: p.expectedCommissioningDate?.toISOString() ?? null,
    last_remark_at: p.projectRemarks[0]?.createdAt?.toISOString() ?? null,
    customer_name: p.customer?.firstName?.trim() || p.customer?.customerName?.trim() || 'Unknown',
    gross_profit: p.grossProfit,
    /** Display label aligned with `availingLoanByBank[].bankLabel` (Zenith loans chart). */
    /** Raw DB value for Projects deep link (`?financingBank=`) when drilling loans by bank. */
    financing_bank: p.financingBank?.trim() ? p.financingBank : null,
    loan_bank_label:
      p.availingLoan && p.financingBank?.trim()
        ? BANK_LABELS[p.financingBank] || p.financingBank
        : '',
    /** Parity with `availingLoanCount` KPI (not Lost, availing loan). */
    availing_loan: Boolean(p.availingLoan),
    /** Project segment (`SUBSIDY` / `NON_SUBSIDY`) — Pending Subsidy KPI = SUBSIDY + COMPLETED. */
    project_type: p.type ?? null,
    /** Resolved payment enum for dashboard payment pills (null → PENDING); N/A bucket uses `matchesZenithPaymentNaBucket` client-side. */
    payment_status: p.paymentStatus ?? 'PENDING',
    panel_brand: p.panelBrand?.trim() ? p.panelBrand.trim() : null,
    inverter_brand: p.inverterBrand?.trim() ? p.inverterBrand.trim() : null,
    roof_type: p.roofType?.trim() ? p.roofType.trim() : null,
    system_capacity_kw:
      p.systemCapacity != null && Number(p.systemCapacity) > 0 ? Number(p.systemCapacity) : null,
  }));
}

/** Mean days in current status (stageEnteredAt ?? createdAt → now) for Zenith funnel tooltips. */
async function computeAvgDaysByProjectStatus(where: Prisma.ProjectWhereInput): Promise<Record<string, number>> {
  const rows = await prisma.project.findMany({
    where,
    select: { projectStatus: true, stageEnteredAt: true, createdAt: true },
    take: ZENITH_FUNNEL_METRICS_PROJECT_CAP,
    orderBy: { updatedAt: 'desc' },
  });
  const acc: Record<string, { sum: number; n: number }> = {};
  const now = Date.now();
  for (const r of rows) {
    const start = r.stageEnteredAt ?? r.createdAt;
    if (!start) continue;
    const days = (now - start.getTime()) / 86400000;
    const k = r.projectStatus;
    if (!acc[k]) acc[k] = { sum: 0, n: 0 };
    acc[k].sum += days;
    acc[k].n += 1;
  }
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(acc)) {
    if (v.n > 0) out[k] = Math.round((v.sum / v.n) * 10) / 10;
  }
  return out;
}

function mergeProjectsByStatusAvgDays(
  rows: { status: string; statusLabel: string; count: number }[],
  avgMap: Record<string, number>
): { status: string; statusLabel: string; count: number; avgDaysInStage: number | null }[] {
  return rows.map((r) => ({
    ...r,
    avgDaysInStage: avgMap[r.status] != null && Number.isFinite(avgMap[r.status]) ? avgMap[r.status]! : null,
  }));
}

type PaymentStatusBucketRow = {
  status: string;
  count: number;
  totalValue: number;
  outstanding: number;
};

/**
 * Payment Quick Access buckets — same logic as Sales dashboard (aggregate + groupBy, no findMany).
 * N/A = no/zero order value OR early/lost stages; else group by paymentStatus (null → PENDING).
 */
async function buildProjectsByPaymentStatus(where: Prisma.ProjectWhereInput): Promise<PaymentStatusBucketRow[]> {
  const earlyOrLostStatuses: ProjectStatus[] = [
    ProjectStatus.LEAD,
    ProjectStatus.SITE_SURVEY,
    ProjectStatus.PROPOSAL,
    ProjectStatus.LOST,
  ];
  const [naCount, naTotals, paidGroups] = await Promise.all([
    prisma.project.count({
      where: {
        ...where,
        OR: [
          { projectCost: null },
          { projectCost: 0 },
          { projectStatus: { in: earlyOrLostStatuses } },
        ],
      },
    }),
    prisma.project.aggregate({
      where: {
        ...where,
        OR: [
          { projectCost: null },
          { projectCost: 0 },
          { projectStatus: { in: earlyOrLostStatuses } },
        ],
      },
      _sum: { projectCost: true },
    }),
    prisma.project.groupBy({
      by: ['paymentStatus'],
      where: {
        ...where,
        projectCost: { gt: 0 },
        projectStatus: { notIn: earlyOrLostStatuses },
      },
      _count: { _all: true },
      _sum: { projectCost: true, balanceAmount: true },
    }),
  ]);

  return [
    {
      status: 'N/A',
      count: naCount,
      totalValue: naTotals._sum.projectCost ?? 0,
      outstanding: 0,
    },
    ...paidGroups.map((g) => {
      const paymentStatus = (g.paymentStatus ?? PaymentStatus.PENDING) as PaymentStatus;
      return {
        status: String(paymentStatus),
        count: g._count._all,
        totalValue: g._sum.projectCost ?? 0,
        outstanding:
          paymentStatus === PaymentStatus.PENDING || paymentStatus === PaymentStatus.PARTIAL ? (g._sum.balanceAmount ?? 0) : 0,
      };
    }),
  ];
}

// Bank key to display label (for Availing Loan by Bank chart; must match client form options)
const BANK_LABELS: Record<string, string> = {
  SBI: 'State Bank of India (SBI)',
  HDFC_BANK: 'HDFC Bank',
  ICICI_BANK: 'ICICI Bank',
  AXIS_BANK: 'Axis Bank',
  KOTAK_MAHINDRA_BANK: 'Kotak Mahindra Bank',
  INDUSIND_BANK: 'IndusInd Bank',
  YES_BANK: 'YES Bank',
  IDFC_FIRST_BANK: 'IDFC FIRST Bank',
  PUNJAB_NATIONAL_BANK: 'Punjab National Bank (PNB)',
  BANK_OF_BARODA: 'Bank of Baroda',
  CANARA_BANK: 'Canara Bank',
  UNION_BANK_OF_INDIA: 'Union Bank of India',
  FEDERAL_BANK: 'Federal Bank',
  SOUTH_INDIAN_BANK: 'South Indian Bank',
  CATHOLIC_SYRIAN_BANK: 'Catholic Syrian Bank',
  DHANLAXMI_BANK: 'Dhanlaxmi Bank',
  KERALA_GRAMIN_BANK: 'Kerala Gramin Bank',
  KERALA_BANK: 'Kerala Bank',
  KARNATAKA_BANK: 'Karnataka Bank',
  RBL_BANK: 'RBL Bank',
  TAMILNADU_MERCANTILE_BANK: 'Tamilnadu Mercantile Bank',
  CITY_UNION_BANK: 'City Union Bank',
  OTHER: 'Other',
};

function buildAvailingLoanByBank(
  groupByResult: { financingBank: string | null; _count: { id: number } }[]
): { bankKey: string; bankLabel: string; count: number }[] {
  return groupByResult
    .filter((r) => r.financingBank != null && r.financingBank.trim() !== '')
    .map((r) => ({
      bankKey: r.financingBank!,
      bankLabel: BANK_LABELS[r.financingBank!] || r.financingBank!,
      count: r._count?.id ?? 0,
    }))
    .sort((a, b) => {
      // Keep "Other" always at the right (end of array)
      if (a.bankKey === 'OTHER') return 1
      if (b.bankKey === 'OTHER') return -1
      return b.count - a.count
    })
}

type PeBucketKey = 'proposal-ready' | 'draft' | 'not-started' | 'rest';

function toPositiveNumber(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function normalizeGstPercent(raw: unknown, fallback = 18): number {
  const n = Number(raw);
  if (Number.isFinite(n) && n >= 0) return n;
  return fallback;
}

/**
 * PE order value excluding GST from saved Costing Sheet payload.
 * Mirrors Proposal Engine costing logic (margin first, then GST per row).
 */
function computePeOrderValueExGstFromCosting(costing: {
  items: unknown;
  marginPct: number;
  grandTotal: number;
  showGst: boolean;
}): number {
  const grandTotal = toPositiveNumber(costing.grandTotal);
  if (grandTotal <= 0) return 0;
  if (!costing.showGst) return grandTotal;
  if (!Array.isArray(costing.items)) return Math.round(grandTotal / 1.18);

  const marginMultiplier = 1 + (Number.isFinite(costing.marginPct) ? costing.marginPct : 0) / 100;
  let gstTotal = 0;
  let baseTotal = 0;

  for (const row of costing.items as Array<Record<string, unknown>>) {
    const qty = toPositiveNumber(row?.quantity);
    const unitCost = toPositiveNumber(row?.unitCost);
    if (qty <= 0 || unitCost <= 0) continue;

    const category = String(row?.category ?? '').toLowerCase();
    const defaultGst = category === 'pv-modules' ? 5 : 18;
    const gstPct = normalizeGstPercent(row?.gstPercent, defaultGst);
    const rowBase = qty * unitCost * marginMultiplier;
    baseTotal += rowBase;
    gstTotal += rowBase * (gstPct / 100);
  }

  // If no usable rows, fallback to reverse GST from grand total.
  if (baseTotal <= 0) return Math.round(grandTotal / 1.18);
  const exGst = grandTotal - gstTotal;
  return exGst > 0 ? exGst : 0;
}

/**
 * Lightweight FY list for filter dropdowns (revenue-eligible projects, salesperson-scoped for Sales).
 * Used by every role on Zenith / Dashboard bootstrap — not a substitute for KPI payloads.
 */
router.get('/financial-years', authenticate, async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    const role = req.user?.role;
    if (!role || !userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const allowed: UserRole[] = [
      UserRole.SALES,
      UserRole.OPERATIONS,
      UserRole.FINANCE,
      UserRole.MANAGEMENT,
      UserRole.ADMIN,
    ];
    if (!allowed.includes(role)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const baseWhere: Record<string, unknown> = {};
    if (role === UserRole.SALES) {
      baseWhere.salespersonId = userId;
    }
    const where = applyDateFilters(baseWhere, [], [], []);
    const revenueWhere = getRevenueWhere(where);
    // `year` is required on Project — do not use `year: { not: null }` (Prisma rejects `not: null` on String filters).
    const rows = await prisma.project.groupBy({
      by: ['year'],
      where: revenueWhere,
      _count: { _all: true },
    });
    const fys = rows
      .map((r) => r.year)
      .filter((y): y is string => typeof y === 'string' && y.trim() !== '')
      .sort((a, b) => String(a).localeCompare(String(b)));

    res.json({
      projectValueProfitByFY: fys.map((fy) => ({
        fy,
        totalProjectValue: 0,
        totalProfit: 0,
      })),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load financial years' });
  }
});

// Sales Dashboard
router.get('/sales', authenticate, async (req: Request, res) => {
  try {
    const userId = req.user?.id;
    const role = req.user?.role;
    const fyFilters = req.query.fy ? (Array.isArray(req.query.fy) ? req.query.fy : [req.query.fy]) as string[] : [];
    const monthFilters = req.query.month ? (Array.isArray(req.query.month) ? req.query.month : [req.query.month]) as string[] : [];
    const quarterFilters = req.query.quarter ? (Array.isArray(req.query.quarter) ? req.query.quarter : [req.query.quarter]) as string[] : [];

    const baseWhere: any = {};
    if (role === UserRole.SALES) {
      baseWhere.salespersonId = userId;
    }
    
    // Apply FY, quarter and month filters (dashboard tiles only)
    const where = applyDateFilters(baseWhere, fyFilters, monthFilters, quarterFilters);

    const revenueWhere = getRevenueWhere(where);
    if (process.env.NODE_ENV === 'development') {
      const revenueCount = await prisma.project.count({ where: revenueWhere });
      const sampleProjects = await prisma.project.findMany({
        where: revenueWhere,
        take: 3,
        select: { id: true, projectStatus: true, projectStage: true, projectCost: true },
      });
      if (process.env.NODE_ENV === 'development') {
        console.log('[SALES DASHBOARD] Revenue filter:', JSON.stringify(revenueWhere, null, 2), 'count:', revenueCount, 'sample:', sampleProjects);
      }
    }

    const whereFYSeries = getRevenueWhere(where);
    const pipelineWhereBase = {
      projectCost: { not: null },
      projectStatus: { not: ProjectStatus.LOST },
    };
    const pipelineWhereFY = { ...where, ...pipelineWhereBase };

    const [
      totalCapacity,
      pipelineCapacity,
      totalRevenue,
      totalProfit,
      projectsByStatusRawFromPromise,
      revenueBySalesperson,
      projectValueByTypeRaw,
      pipelineByLeadSourceRaw,
      pipelineByTypeRaw,
      projectValueByFY,
      profitByFY,
      capacityByFY,
      pipelineByFY,
      lostRowsSales,
      avgDaysByStatusSales,
      totalPipeline,
      profitabilityData,
      availingLoanByBankRaw,
      availingLoanCount,
      pendingSubsidyCount,
      projectsByPaymentStatus,
    ] = await Promise.all([
      // Total capacity sold (only confirmed/completed projects, same filter as Total Revenue)
      (async () => {
        const capacityWhere = getRevenueWhere(where);
        capacityWhere.systemCapacity = { not: null };
        return await prisma.project.aggregate({
          where: capacityWhere,
          _sum: { systemCapacity: true },
        });
      })(),
      // Pipeline capacity (kW) = sum of systemCapacity for all non-lost projects (same scope as Total Pipeline, but capacity)
      prisma.project.aggregate({
        where: { ...where, projectStatus: { not: ProjectStatus.LOST }, systemCapacity: { not: null } },
        _sum: { systemCapacity: true },
      }),
      // Total revenue (only confirmed/completed projects, excluding leads/survey/proposal)
      (async () => {
        const revenueWhereInner = getRevenueWhere(where);
        const result = await prisma.project.aggregate({
          where: revenueWhereInner,
          _sum: { projectCost: true },
        });
        if (process.env.NODE_ENV === 'development') {
          console.log('[SALES DASHBOARD] Revenue filter:', JSON.stringify(revenueWhereInner, null, 2), 'result:', result);
        }
        return result;
      })(),
      // Total profit (grossProfit for same project set as revenue)
      prisma.project.aggregate({
        where: { ...getRevenueWhere(where), grossProfit: { not: null } },
        _sum: { grossProfit: true },
      }),
      // Projects by status (also used for pipeline tile counts)
      prisma.project.groupBy({
        by: ['projectStatus'],
        where,
        _count: { id: true },
      }),
      // Revenue by salesperson (for all roles; Sales sees only their own, Management/Admin see all)
      prisma.project.groupBy({
        by: ['salespersonId'],
        where: getRevenueWhere({ ...where, salespersonId: { not: null } }),
        _sum: { projectCost: true },
        _count: { id: true },
      }),
      aggregateProjectsByCustomerType(getRevenueWhere(where)),
      prisma.project.groupBy({
        by: ['leadSource'],
        where: { ...getPipelineWhere(where), leadSource: { not: null } },
        _sum: { projectCost: true },
        _count: { id: true },
      }),
      aggregateProjectsByCustomerType(getPipelineWhere(where)),
      prisma.project.groupBy({
        by: ['year'],
        where: whereFYSeries,
        _sum: { projectCost: true },
      }),
      prisma.project.groupBy({
        by: ['year'],
        where: { ...whereFYSeries, grossProfit: { not: null } },
        _sum: { grossProfit: true },
      }),
      prisma.project.groupBy({
        by: ['year'],
        where: { ...whereFYSeries, systemCapacity: { not: null } },
        _sum: { systemCapacity: true },
      }),
      prisma.project.groupBy({
        by: ['year'],
        where: pipelineWhereFY,
        _sum: { projectCost: true },
      }),
      loadLostOrderValueRows(where as Prisma.ProjectWhereInput),
      computeAvgDaysByProjectStatus(where),
      prisma.project.aggregate({
        where: { ...where, ...pipelineWhereBase },
        _sum: { projectCost: true },
      }),
      prisma.project.findMany({
        where: {
          ...where,
          projectStatus: { not: ProjectStatus.LOST },
          profitability: { not: null },
        },
        select: {
          id: true,
          profitability: true,
          customer: {
            select: {
              firstName: true,
              customerName: true,
            },
          },
        },
        orderBy: {
          profitability: 'desc',
        },
        take: 50,
      }),
      prisma.project.groupBy({
        by: ['financingBank'],
        where: { ...where, availingLoan: true, financingBank: { not: null } },
        _count: { id: true },
      }),
      prisma.project.count({
        where: { ...where, projectStatus: { not: ProjectStatus.LOST }, availingLoan: true },
      }),
      prisma.project.count({
        where: {
          ...where,
          type: ProjectType.SUBSIDY,
          projectStatus: ProjectStatus.COMPLETED,
        },
      }),
      buildProjectsByPaymentStatus(where as Prisma.ProjectWhereInput),
    ]);

    // Get salesperson names for revenue breakdown
    let revenueBreakdown: Array<{
      salespersonId: string | null;
      salespersonName: string;
      revenue: number;
      projectCount: number;
    }> = [];
    if (revenueBySalesperson.length > 0) {
      const salespersonIds = revenueBySalesperson
        .map((r) => r.salespersonId)
        .filter((id): id is string => id !== null);
      const salespeople = await prisma.user.findMany({
        where: { id: { in: salespersonIds } },
        select: { id: true, name: true },
      });
      revenueBreakdown = revenueBySalesperson.map((r) => ({
        salespersonId: r.salespersonId,
        salespersonName: salespeople.find((s) => s.id === r.salespersonId)?.name || 'Unknown',
        revenue: r._sum.projectCost || 0,
        projectCount: r._count.id,
      }));
    }

    const valueByTypeWithPercentage = withChartPercentages(projectValueByTypeRaw);

    const pipelineByLeadSource = pipelineByLeadSourceRaw.map((item) => {
      let label = '';
      switch (item.leadSource) {
        case LeadSource.WEBSITE: label = 'Website'; break;
        case LeadSource.REFERRAL: label = 'Referral'; break;
        case LeadSource.GOOGLE: label = 'Google'; break;
        case LeadSource.CHANNEL_PARTNER: label = 'Channel Partner'; break;
        case LeadSource.DIGITAL_MARKETING: label = 'Digital Marketing'; break;
        case LeadSource.SALES: label = 'Sales'; break;
        case LeadSource.MANAGEMENT_CONNECT: label = 'Management Connect'; break;
        case LeadSource.OTHER: label = 'Other'; break;
        default: label = item.leadSource || 'Unknown';
      }
      return {
        leadSource: item.leadSource,
        leadSourceLabel: label,
        pipeline: item._sum.projectCost || 0,
        projectCount: item._count.id,
      };
    });
    pipelineByLeadSource.sort((a, b) => b.pipeline - a.pipeline);

    const pipelineByTypeWithPercentage = withChartPercentages(pipelineByTypeRaw);

    const lostByYearSales = lostOrderValueByYear(lostRowsSales);
    const lostOrderValue = sumLostOrderValue(lostRowsSales);

    // Combine the data by financial year
    const allFYs = new Set([
      ...projectValueByFY.map((item) => item.year),
      ...profitByFY.map((item) => item.year),
      ...capacityByFY.map((item) => item.year),
      ...pipelineByFY.map((item) => item.year),
      ...lostRowsSales.map((item) => item.year),
    ]);

    let projectValueProfitByFY: ProjectValueProfitFYRow[] = Array.from(allFYs)
      .sort()
      .map((fy) => ({
        fy,
        totalProjectValue: projectValueByFY.find((item) => item.year === fy)?._sum.projectCost || 0,
        totalProfit: profitByFY.find((item) => item.year === fy)?._sum.grossProfit || 0,
        totalCapacity: capacityByFY.find((item) => item.year === fy)?._sum.systemCapacity || 0,
        totalPipeline: pipelineByFY.find((item) => item.year === fy)?._sum.projectCost || 0,
        lostOrderValue: lostByYearSales.get(fy) || 0,
      }));

    const baseWherePrevSales: Record<string, unknown> = {};
    if (role === UserRole.SALES) baseWherePrevSales.salespersonId = userId!;
    projectValueProfitByFY = await appendPreviousFYToProjectValueProfitByFY(
      fyFilters,
      projectValueProfitByFY,
      baseWherePrevSales,
      'full'
    );

    // Total Leads + pipeline tiles: same projectStatus groupBy as Projects by Stage (no extra counts)
    const totalLeadsCount = countFromStatusGroupBy(
      projectsByStatusRawFromPromise,
      ProjectStatus.LEAD,
    );
    const pipelineSurvey = countFromStatusGroupBy(
      projectsByStatusRawFromPromise,
      ProjectStatus.SITE_SURVEY,
    );
    const pipelineProposal = countFromStatusGroupBy(
      projectsByStatusRawFromPromise,
      ProjectStatus.PROPOSAL,
    );
    const pipelineApproved = countFromStatusGroupBy(
      projectsByStatusRawFromPromise,
      ProjectStatus.CONFIRMED,
    );
    const pipelineAtRisk = countFromStatusGroupBy(projectsByStatusRawFromPromise, [
      ProjectStatus.LEAD,
      ProjectStatus.SITE_SURVEY,
      ProjectStatus.PROPOSAL,
    ]);

    // Build chart-ready projects by status (single place)
    let projectsByStatus = buildProjectsByStatus(
      (projectsByStatusRawFromPromise || []).map((r) => ({ status: r.projectStatus, _count: r._count.id }))
    );
    projectsByStatus = mergeProjectsByStatusAvgDays(projectsByStatus, avgDaysByStatusSales);

    // The detailed LeadStatus-based metrics (NEW / QUALIFIED / CONVERTED) and
    // expected values are not used on the frontend today, so we keep them as
    // zeroed placeholders for now to avoid confusing empty data.
    const newLeads = 0;
    const qualifiedLeads = 0;
    const convertedLeads = 0;
    const conversionRate = '0';

    const leadsBySourceArray: Array<{ source: string; count: number; expectedValue: number }> = [];

    // Map to word cloud data - use firstName (required), profitability from Sales & Commercial section
    const wordCloudData = profitabilityData.map((p) => {
      // Use firstName - only fallback to customerName if firstName is truly empty/null
      const firstName = p.customer?.firstName?.trim();
      const text = firstName || p.customer?.customerName?.trim() || 'Unknown';
      
      // Profitability from Sales & Commercial section
      const profitability = p.profitability || 0;
      
      return {
        text: text || 'Unknown',
        value: profitability,
      };
    });

    const availingLoanByBank = buildAvailingLoanByBank(availingLoanByBankRaw);

    // When one FY and quarter/month selected: same period in previous year for YoY
    let previousYearSamePeriod: PreviousYearSamePeriodPayload | null = null;
    if (fyFilters.length === 1 && (quarterFilters.length > 0 || monthFilters.length > 0)) {
      const previousFY = getPreviousFY(fyFilters[0]);
      if (previousFY) {
        const wherePrev = applyDateFilters(baseWhere, [previousFY], monthFilters, quarterFilters);
        const revenueWherePrev = getRevenueWhere(wherePrev);
        const pipelineWherePrev = {
          ...wherePrev,
          projectCost: { not: null },
          projectStatus: { not: ProjectStatus.LOST },
          OR: [
            { projectStage: null },
            { projectStage: ProjectStage.SURVEY },
            { projectStage: ProjectStage.PROPOSAL },
          ],
        };
        const [prevCapacity, prevRevenue, prevProfit, prevPipeline, prevConversionPipe, prevLostRows] =
          await Promise.all([
          prisma.project.aggregate({
            where: { ...revenueWherePrev, systemCapacity: { not: null } },
            _sum: { systemCapacity: true },
          }),
          prisma.project.aggregate({
            where: revenueWherePrev,
            _sum: { projectCost: true },
          }),
          prisma.project.aggregate({
            where: { ...revenueWherePrev, grossProfit: { not: null } },
            _sum: { grossProfit: true },
          }),
          prisma.project.aggregate({
            where: pipelineWherePrev,
            _sum: { projectCost: true },
          }),
          prisma.project.aggregate({
            where: { ...wherePrev, ...DASHBOARD_PIPELINE_WHERE_BASE },
            _sum: { projectCost: true },
          }),
          loadLostOrderValueRows(wherePrev),
        ]);
        previousYearSamePeriod = {
          totalCapacity: prevCapacity._sum.systemCapacity ?? 0,
          totalRevenue: prevRevenue._sum.projectCost ?? 0,
          totalProfit: prevProfit._sum.grossProfit ?? 0,
          totalPipeline: prevPipeline._sum.projectCost ?? 0,
          conversionPipeline: prevConversionPipe._sum.projectCost ?? 0,
          lostOrderValue: sumLostOrderValue(prevLostRows),
        };
      }
    }

    const zenithExplorerProjects: Awaited<ReturnType<typeof loadZenithExplorerProjects>> = [];

    res.json({
      leads: {
        total: totalLeadsCount,
        new: newLeads,
        qualified: qualifiedLeads,
        converted: convertedLeads,
        conversionRate,
        bySource: leadsBySourceArray,
      },
      revenue: {
        totalCapacity: totalCapacity._sum.systemCapacity || 0,
        totalRevenue: totalRevenue._sum.projectCost || 0,
        expectedRevenue: totalRevenue._sum.projectCost || 0, // Using same for now
      },
      pipelineCapacityKW: pipelineCapacity._sum.systemCapacity || 0,
      pipeline: {
        survey: pipelineSurvey,
        proposal: pipelineProposal,
        approved: pipelineApproved,
        atRisk: pipelineAtRisk,
      },
      totalPipeline: totalPipeline._sum.projectCost || 0,
      lostOrderValue,
      totalProfit: totalProfit._sum.grossProfit ?? 0,
      previousYearSamePeriod,
      revenueBySalesperson: revenueBreakdown,
      projectValueByType: valueByTypeWithPercentage,
      projectValueProfitByFY,
      wordCloudData,
      pipelineByLeadSource,
      pipelineByType: pipelineByTypeWithPercentage,
      projectsByStatus,
      projectsByPaymentStatus,
      availingLoanByBank,
      availingLoanCount,
      pendingSubsidyCount,
      zenithExplorerProjects,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Operations Dashboard
router.get('/operations', authenticate, async (req: Request, res) => {
  try {
    const fyFilters = req.query.fy ? (Array.isArray(req.query.fy) ? req.query.fy : [req.query.fy]) as string[] : [];
    const monthFilters = req.query.month ? (Array.isArray(req.query.month) ? req.query.month : [req.query.month]) as string[] : [];
    const quarterFilters = req.query.quarter ? (Array.isArray(req.query.quarter) ? req.query.quarter : [req.query.quarter]) as string[] : [];

    const baseWhere: any = {};
    const where = applyDateFilters(baseWhere, fyFilters, monthFilters, quarterFilters);
    
    const [
      pendingInstallation,
      submittedForSubsidy,
      subsidyCredited,
      completedInstallation,
      pendingSubsidy,
      pendingSubsidyCount,
      ksebBottlenecks,
      mnreBottlenecks,
      confirmedOrderRevenueAgg,
    ] = await Promise.all([
      // Projects pending installation
      prisma.project.count({
        where: {
          ...where,
          projectStatus: { in: [ProjectStatus.CONFIRMED, ProjectStatus.UNDER_INSTALLATION] },
        },
      }),
      // Submitted for subsidy
      prisma.project.count({
        where: { ...where, projectStatus: ProjectStatus.SUBMITTED_FOR_SUBSIDY },
      }),
      // Subsidy credited
      prisma.project.count({
        where: { ...where, projectStatus: ProjectStatus.COMPLETED_SUBSIDY_CREDITED },
      }),
      // Completed installation (COMPLETED + COMPLETED_SUBSIDY_CREDITED)
      prisma.project.count({
        where: {
          ...where,
          projectStatus: { in: [ProjectStatus.COMPLETED, ProjectStatus.COMPLETED_SUBSIDY_CREDITED] },
        },
      }),
      // Pending subsidy list (legacy ops: submitted but not credited) — keep for Ops dashboard list
      prisma.project.findMany({
        where: {
          ...where,
          projectStatus: ProjectStatus.SUBMITTED_FOR_SUBSIDY,
          subsidyRequestDate: { not: null },
        },
        select: {
          id: true,
          customer: {
            select: {
              customerName: true,
            },
          },
          subsidyRequestDate: true,
          projectStatus: true,
        },
      }),
      // Zenith KPI: Subsidy segment + Completed (Projects `pendingSubsidy=true`)
      prisma.project.count({
        where: {
          ...where,
          type: ProjectType.SUBSIDY,
          projectStatus: ProjectStatus.COMPLETED,
        },
      }),
      // KSEB bottlenecks (feasibility or registration pending)
      prisma.project.findMany({
        where: {
          ...where,
          OR: [
            { feasibilityDate: null, projectStatus: { not: ProjectStatus.LEAD } },
            { registrationDate: null, projectStatus: { not: ProjectStatus.LEAD } },
          ],
        },
        select: {
          id: true,
          customer: {
            select: {
              customerName: true,
            },
          },
          feasibilityDate: true,
          registrationDate: true,
          projectStatus: true,
        },
      }),
      // MNRE bottlenecks
      prisma.project.findMany({
        where: {
          ...where,
          OR: [
            { mnrePortalRegistrationDate: null, projectStatus: { not: ProjectStatus.LEAD } },
            { installationCompletionDate: null, projectStatus: { not: ProjectStatus.LEAD } },
          ],
        },
        select: {
          id: true,
          customer: {
            select: {
              customerName: true,
            },
          },
          mnrePortalRegistrationDate: true,
          installationCompletionDate: true,
          projectStatus: true,
        },
      }),
      prisma.project.aggregate({
        where: getRevenueWhere(where),
        _sum: { projectCost: true },
      }),
    ]);

    const confirmedOrderRevenue = confirmedOrderRevenueAgg._sum.projectCost ?? 0;

    // Calculate project value by type for pie chart (with optional FY filter) - only confirmed/completed projects
    const valueByTypeWithPercentage = withChartPercentages(
      await aggregateProjectsByCustomerType(getRevenueWhere(where)),
    );

    // Calculate project value and profit by financial year (only confirmed/completed projects)
    const projectValueByFY = await prisma.project.groupBy({
      by: ['year'],
      where: getRevenueWhere(where),
      _sum: { projectCost: true },
    });

    const profitByFY = await prisma.project.groupBy({
      by: ['year'],
      where: { ...getRevenueWhere(where), grossProfit: { not: null } },
      _sum: { grossProfit: true },
    });

    // Combine the data by financial year
    const allFYs = new Set([
      ...projectValueByFY.map((item) => item.year),
      ...profitByFY.map((item) => item.year),
    ]);

    let projectValueProfitByFY = Array.from(allFYs)
      .sort()
      .map((fy) => ({
        fy,
        totalProjectValue: projectValueByFY.find((item) => item.year === fy)?._sum.projectCost || 0,
        totalProfit: profitByFY.find((item) => item.year === fy)?._sum.grossProfit || 0,
      }));

    projectValueProfitByFY = await appendPreviousFYToProjectValueProfitByFY(
      fyFilters,
      projectValueProfitByFY,
      {},
      'revenueProfitOnly'
    );

    // Projects by Stage / Execution Status (for Operations and shared chart)
    const projectsByStatusRaw = await prisma.project.groupBy({
      by: ['projectStatus'],
      where,
      _count: { id: true },
    });
    let projectsByStatus = buildProjectsByStatus(
      projectsByStatusRaw.map((r) => ({ status: r.projectStatus, _count: r._count.id }))
    );
    const avgDaysByStatusOps = await computeAvgDaysByProjectStatus(where);
    projectsByStatus = mergeProjectsByStatusAvgDays(projectsByStatus, avgDaysByStatusOps);

    // Projects by payment status (for Quick Access tile – Operations scope)
    // Avoid loading all projects into Node. Compute buckets via groupBy + aggregates.
    const earlyOrLostStatuses: ProjectStatus[] = [
      ProjectStatus.LEAD,
      ProjectStatus.SITE_SURVEY,
      ProjectStatus.PROPOSAL,
      ProjectStatus.LOST,
    ];

    const [naCount, naTotals, paidGroups, outstandingAgg] = await Promise.all([
      prisma.project.count({
        where: {
          ...where,
          OR: [
            { projectCost: null },
            { projectCost: 0 },
            { projectStatus: { in: earlyOrLostStatuses } },
          ],
        },
      }),
      prisma.project.aggregate({
        where: {
          ...where,
          OR: [
            { projectCost: null },
            { projectCost: 0 },
            { projectStatus: { in: earlyOrLostStatuses } },
          ],
        },
        _sum: { projectCost: true },
      }),
      prisma.project.groupBy({
        by: ['paymentStatus'],
        where: {
          ...where,
          projectCost: { gt: 0 },
          projectStatus: { notIn: earlyOrLostStatuses },
        },
        _count: { _all: true },
        _sum: { projectCost: true, balanceAmount: true },
      }),
      prisma.project.aggregate({
        where: {
          ...where,
          projectCost: { gt: 0 },
          projectStatus: { notIn: earlyOrLostStatuses },
          paymentStatus: { in: [PaymentStatus.PENDING, PaymentStatus.PARTIAL] },
        },
        _sum: { balanceAmount: true },
      }),
    ]);

    const projectsByPaymentStatus = [
      {
        status: 'N/A',
        count: naCount,
        totalValue: naTotals._sum.projectCost ?? 0,
        outstanding: 0,
      },
      ...paidGroups.map((g) => ({
        status: String(g.paymentStatus ?? 'PENDING'),
        count: g._count._all,
        totalValue: g._sum.projectCost ?? 0,
        // Only treat PENDING/PARTIAL as outstanding; others report 0 for this field.
        outstanding:
          g.paymentStatus === PaymentStatus.PENDING || g.paymentStatus === PaymentStatus.PARTIAL
            ? (g._sum.balanceAmount ?? 0)
            : 0,
      })),
    ];

    let previousYearOperationsKpis: {
      pendingInstallation: number
      completedInstallation: number
      subsidyCredited: number
      confirmedRevenue: number
    } | null = null;
    if (fyFilters.length === 1) {
      const previousFY = getPreviousFY(fyFilters[0]!);
      if (previousFY) {
        const wherePrev = applyDateFilters(baseWhere, [previousFY], monthFilters, quarterFilters);
        const [pendPrev, donePrev, credPrev, revPrevAgg] = await Promise.all([
          prisma.project.count({
            where: {
              ...wherePrev,
              projectStatus: { in: [ProjectStatus.CONFIRMED, ProjectStatus.UNDER_INSTALLATION] },
            },
          }),
          prisma.project.count({
            where: {
              ...wherePrev,
              projectStatus: { in: [ProjectStatus.COMPLETED, ProjectStatus.COMPLETED_SUBSIDY_CREDITED] },
            },
          }),
          prisma.project.count({
            where: { ...wherePrev, projectStatus: ProjectStatus.COMPLETED_SUBSIDY_CREDITED },
          }),
          prisma.project.aggregate({
            where: getRevenueWhere(wherePrev),
            _sum: { projectCost: true },
          }),
        ]);
        previousYearOperationsKpis = {
          pendingInstallation: pendPrev,
          completedInstallation: donePrev,
          subsidyCredited: credPrev,
          confirmedRevenue: revPrevAgg._sum.projectCost ?? 0,
        };
      }
    }

    const zenithExplorerProjects: Awaited<ReturnType<typeof loadZenithExplorerProjects>> = [];

    res.json({
      pendingInstallation,
      submittedForSubsidy,
      subsidyCredited,
      completedInstallation,
      confirmedOrderRevenue,
      pendingSubsidyCount,
      pendingSubsidy: pendingSubsidy.map((p) => ({
        ...p,
        customerName: p.customer?.customerName || 'Unknown',
        daysPending: p.subsidyRequestDate
          ? Math.floor(
              (Date.now() - new Date(p.subsidyRequestDate).getTime()) / (1000 * 60 * 60 * 24)
            )
          : null,
      })),
      ksebBottlenecks,
      mnreBottlenecks,
      projectValueByType: valueByTypeWithPercentage,
      projectValueProfitByFY,
      projectsByStatus,
      projectsByPaymentStatus,
      previousYearOperationsKpis,
      zenithExplorerProjects,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Finance Dashboard
router.get('/finance', authenticate, async (req: Request, res) => {
  try {
    const fyFilters = req.query.fy ? (Array.isArray(req.query.fy) ? req.query.fy : [req.query.fy]) as string[] : [];
    const monthFilters = req.query.month ? (Array.isArray(req.query.month) ? req.query.month : [req.query.month]) as string[] : [];
    const quarterFilters = req.query.quarter ? (Array.isArray(req.query.quarter) ? req.query.quarter : [req.query.quarter]) as string[] : [];

    const baseWhere: any = {};
    const where = applyDateFilters(baseWhere, fyFilters, monthFilters, quarterFilters);

    const [
      totalProjectValue,
      totalAmountReceived,
      totalGrossProfit,
      profitByProject,
      profitBySalesperson,
    ] = await Promise.all([
      // Total project value (only confirmed/completed projects)
      prisma.project.aggregate({
        _sum: { projectCost: true },
        where: getRevenueWhere(where),
      }),
      // Total amount received
      prisma.project.aggregate({
        _sum: { totalAmountReceived: true },
        where,
      }),
      prisma.project.aggregate({
        _sum: { grossProfit: true },
        where: { ...getRevenueWhere(where), grossProfit: { not: null } },
      }),
      // Profit by project
      prisma.project.findMany({
        where: { ...where, finalProfit: { not: null } },
        select: {
          id: true,
          customer: {
            select: {
              customerName: true,
            },
          },
          projectCost: true,
          finalProfit: true,
          salesperson: {
            select: { id: true, name: true },
          },
        },
        orderBy: { finalProfit: 'desc' },
        take: 20,
      }),
      // Profit by salesperson
      prisma.project.groupBy({
        by: ['salespersonId'],
        where: { ...where, salespersonId: { not: null }, finalProfit: { not: null } },
        _sum: { finalProfit: true },
        _count: { id: true },
      }),
    ]);

    // Compute payment status buckets + totalOutstanding without loading all projects into Node.
    const earlyOrLostStatuses: ProjectStatus[] = [
      ProjectStatus.LEAD,
      ProjectStatus.SITE_SURVEY,
      ProjectStatus.PROPOSAL,
      ProjectStatus.LOST,
    ];

    const [naCount, naTotals, paidGroups, outstandingAgg] = await Promise.all([
      prisma.project.count({
        where: {
          ...where,
          OR: [
            { projectCost: null },
            { projectCost: 0 },
            { projectStatus: { in: earlyOrLostStatuses } },
          ],
        },
      }),
      prisma.project.aggregate({
        where: {
          ...where,
          OR: [
            { projectCost: null },
            { projectCost: 0 },
            { projectStatus: { in: earlyOrLostStatuses } },
          ],
        },
        _sum: { projectCost: true },
      }),
      prisma.project.groupBy({
        by: ['paymentStatus'],
        where: {
          ...where,
          projectCost: { gt: 0 },
          projectStatus: { notIn: earlyOrLostStatuses },
        },
        _count: { _all: true },
        _sum: { projectCost: true, balanceAmount: true },
      }),
      prisma.project.aggregate({
        where: {
          ...where,
          projectCost: { gt: 0 },
          projectStatus: { notIn: earlyOrLostStatuses },
          paymentStatus: { in: [PaymentStatus.PENDING, PaymentStatus.PARTIAL] },
        },
        _sum: { balanceAmount: true },
      }),
    ]);

    const totalOutstanding = outstandingAgg._sum.balanceAmount ?? 0;

    const projectsByPaymentStatus = [
      {
        status: 'N/A',
        count: naCount,
        totalValue: naTotals._sum.projectCost ?? 0,
        outstanding: 0,
      },
      ...paidGroups.map((g) => ({
        status: String(g.paymentStatus ?? 'PENDING'),
        count: g._count._all,
        totalValue: g._sum.projectCost ?? 0,
        outstanding:
          g.paymentStatus === PaymentStatus.PENDING || g.paymentStatus === PaymentStatus.PARTIAL
            ? (g._sum.balanceAmount ?? 0)
            : 0,
      })),
    ];

    // Availing Loan count: active pipeline (all stages except Lost) with availingLoan = true (for Quick Access tile)
    // Pending Subsidy = Subsidy segment + Completed (Projects `pendingSubsidy=true`)
    const [availingLoanCount, pendingSubsidyCount, projectsByStatusRawFinance, pendingInstallation, subsidyCredited] = await Promise.all([
      prisma.project.count({
        where: { ...where, projectStatus: { not: ProjectStatus.LOST }, availingLoan: true },
      }),
      prisma.project.count({
        where: {
          ...where,
          type: ProjectType.SUBSIDY,
          projectStatus: ProjectStatus.COMPLETED,
        },
      }),
      prisma.project.groupBy({
        by: ['projectStatus'],
        where,
        _count: { id: true },
      }),
      prisma.project.count({
        where: {
          ...where,
          projectStatus: { in: [ProjectStatus.CONFIRMED, ProjectStatus.UNDER_INSTALLATION] },
        },
      }),
      prisma.project.count({
        where: { ...where, projectStatus: ProjectStatus.COMPLETED_SUBSIDY_CREDITED },
      }),
    ]);
    let projectsByStatus = buildProjectsByStatus(
      projectsByStatusRawFinance.map((r) => ({ status: r.projectStatus, _count: r._count.id }))
    );
    const avgDaysByStatusFin = await computeAvgDaysByProjectStatus(where);
    projectsByStatus = mergeProjectsByStatusAvgDays(projectsByStatus, avgDaysByStatusFin);
    const operations = { pendingInstallation, subsidyCredited };

    // Batch: availingLoanByBank, profitability, projectValueByType, FY series (no cross-deps)
    const [
      availingLoanByBankRawFinance,
      profitabilityDataFinance,
      projectValueByTypeFinance,
      projectValueByFYFinance,
      profitByFYFinance,
    ] = await Promise.all([
      prisma.project.groupBy({
        by: ['financingBank'],
        where: { ...where, availingLoan: true, financingBank: { not: null } },
        _count: { id: true },
      }),
      prisma.project.findMany({
        where: { ...where, projectStatus: { not: ProjectStatus.LOST }, profitability: { not: null } },
        select: {
          id: true,
          profitability: true,
          customer: {
            select: { firstName: true, customerName: true },
          },
        },
        orderBy: { profitability: 'desc' },
        take: 50,
      }),
      aggregateProjectsByCustomerType(getRevenueWhere(where)),
      prisma.project.groupBy({
        by: ['year'],
        where: getRevenueWhere(where),
        _sum: { projectCost: true },
      }),
      prisma.project.groupBy({
        by: ['year'],
        where: { ...getRevenueWhere(where), grossProfit: { not: null } },
        _sum: { grossProfit: true },
      }),
    ]);
    const availingLoanByBank = buildAvailingLoanByBank(availingLoanByBankRawFinance);
    const wordCloudData = profitabilityDataFinance.map((p) => {
      const firstName = p.customer?.firstName?.trim();
      const text = firstName || p.customer?.customerName?.trim() || 'Unknown';
      return { text: text || 'Unknown', value: p.profitability || 0 };
    });

    // Get salesperson names for profit breakdown
    let profitBreakdown: Array<{
      salespersonId: string | null;
      salespersonName: string;
      totalProfit: number;
      projectCount: number;
    }> = [];
    if (profitBySalesperson.length > 0) {
      const salespersonIds = profitBySalesperson
        .map((p) => p.salespersonId)
        .filter((id): id is string => id !== null);
      const salespeople = await prisma.user.findMany({
        where: { id: { in: salespersonIds } },
        select: { id: true, name: true },
      });
      profitBreakdown = profitBySalesperson.map((p) => ({
        salespersonId: p.salespersonId,
        salespersonName: salespeople.find((s) => s.id === p.salespersonId)?.name || 'Unknown',
        totalProfit: p._sum.finalProfit || 0,
        projectCount: p._count.id,
      }));
    }

    // Revenue by customer type + FY (projectValueByTypeFinance = customer-type slices from batch)
    const valueByTypeWithPercentage = withChartPercentages(projectValueByTypeFinance);

    const allFYsFinance = new Set([
      ...projectValueByFYFinance.map((item) => item.year),
      ...profitByFYFinance.map((item) => item.year),
    ]);

    let projectValueProfitByFY = Array.from(allFYsFinance)
      .sort()
      .map((fy) => ({
        fy,
        totalProjectValue: projectValueByFYFinance.find((item) => item.year === fy)?._sum.projectCost || 0,
        totalProfit: profitByFYFinance.find((item) => item.year === fy)?._sum.grossProfit || 0,
      }));

    projectValueProfitByFY = await appendPreviousFYToProjectValueProfitByFY(
      fyFilters,
      projectValueProfitByFY,
      {},
      'revenueProfitOnly'
    );

    let previousYearFinanceKpis: {
      totalProjectValue: number
      totalAmountReceived: number
      totalOutstanding: number
      totalProfit: number
      availingLoanCount: number
    } | null = null;
    if (fyFilters.length === 1) {
      const previousFY = getPreviousFY(fyFilters[0]!);
      if (previousFY) {
        const wherePrev = applyDateFilters(baseWhere, [previousFY], monthFilters, quarterFilters);
        const revenueWherePrev = getRevenueWhere(wherePrev);
        const [prevTV, prevRecv, prevOutstandingAgg, prevProfit, prevLoan] = await Promise.all([
          prisma.project.aggregate({
            where: revenueWherePrev,
            _sum: { projectCost: true },
          }),
          prisma.project.aggregate({
            where: wherePrev,
            _sum: { totalAmountReceived: true },
          }),
          prisma.project.aggregate({
            where: {
              ...wherePrev,
              projectCost: { gt: 0 },
              projectStatus: { notIn: earlyOrLostStatuses },
              paymentStatus: { in: [PaymentStatus.PENDING, PaymentStatus.PARTIAL] },
            },
            _sum: { balanceAmount: true },
          }),
          prisma.project.aggregate({
            where: { ...revenueWherePrev, grossProfit: { not: null } },
            _sum: { grossProfit: true },
          }),
          prisma.project.count({
            where: { ...wherePrev, projectStatus: { not: ProjectStatus.LOST }, availingLoan: true },
          }),
        ]);
        previousYearFinanceKpis = {
          totalProjectValue: prevTV._sum.projectCost ?? 0,
          totalAmountReceived: prevRecv._sum.totalAmountReceived ?? 0,
          totalOutstanding: prevOutstandingAgg._sum.balanceAmount ?? 0,
          totalProfit: prevProfit._sum.grossProfit ?? 0,
          availingLoanCount: prevLoan,
        };
      }
    }

    const zenithExplorerProjects: Awaited<ReturnType<typeof loadZenithExplorerProjects>> = [];

    res.json({
      totalProjectValue: totalProjectValue._sum.projectCost || 0,
      totalAmountReceived: totalAmountReceived._sum.totalAmountReceived || 0,
      totalGrossProfit: totalGrossProfit._sum.grossProfit ?? 0,
      totalOutstanding: totalOutstanding, // Use the calculated totalOutstanding (only PENDING and PARTIAL)
      projectsByPaymentStatus, // Use the calculated effective payment status
      availingLoanCount,
      pendingSubsidyCount,
      availingLoanByBank,
      projectsByStatus,
      operations,
      wordCloudData,
      profitByProject,
      profitBySalesperson: profitBreakdown,
      projectValueByType: valueByTypeWithPercentage,
      projectValueProfitByFY,
      previousYearFinanceKpis,
      zenithExplorerProjects,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Management Dashboard (aggregated view)
router.get('/management', authenticate, async (req: Request, res) => {
  try {
    const fyFilters = req.query.fy ? (Array.isArray(req.query.fy) ? req.query.fy : [req.query.fy]) as string[] : [];
    const monthFilters = req.query.month ? (Array.isArray(req.query.month) ? req.query.month : [req.query.month]) as string[] : [];
    const quarterFilters = req.query.quarter ? (Array.isArray(req.query.quarter) ? req.query.quarter : [req.query.quarter]) as string[] : [];

    const baseWhere: any = {};
    const where = applyDateFilters(baseWhere, fyFilters, monthFilters, quarterFilters);

    const [sales, operations, finance] = await Promise.all([
      // Sales metrics
      (async () => {
        const [totalLeads, totalCapacity, totalRevenue] = await Promise.all([
          prisma.project.count({ where: { ...where, projectStatus: ProjectStatus.LEAD } }),
          (async () => {
            const capacityWhere = getRevenueWhere(where);
            capacityWhere.systemCapacity = { not: null };
            return await prisma.project.aggregate({
              _sum: { systemCapacity: true },
              where: capacityWhere, // Use same filter as Total Revenue (only confirmed/completed projects)
            });
          })(),
          prisma.project.aggregate({
            _sum: { projectCost: true },
            where: getRevenueWhere(where), // Use getRevenueWhere to exclude LOST and only include confirmed/completed projects
          }),
        ]);
        return {
          totalLeads,
          totalCapacity: totalCapacity._sum.systemCapacity || 0,
          totalRevenue: totalRevenue._sum.projectCost || 0,
        };
      })(),
      // Operations metrics
      (async () => {
        const [pendingInstallation, subsidyCredited, pendingSubsidy] = await Promise.all([
          prisma.project.count({
            where: {
              ...where,
              projectStatus: ProjectStatus.UNDER_INSTALLATION,
            },
          }),
          prisma.project.count({
            where: { ...where, projectStatus: ProjectStatus.COMPLETED_SUBSIDY_CREDITED },
          }),
          prisma.project.count({
            where: { ...where, projectStatus: ProjectStatus.SUBMITTED_FOR_SUBSIDY },
          }),
        ]);
        return {
          pendingInstallation,
          subsidyCredited,
          pendingSubsidy,
        };
      })(),
      // Finance metrics
      (async () => {
        const [totalValue, totalReceived, totalOutstanding, totalProfit] = await Promise.all([
          prisma.project.aggregate({
            _sum: { projectCost: true },
            where: getRevenueWhere(where),
          }),
          prisma.project.aggregate({
            _sum: { totalAmountReceived: true },
            where,
          }),
          prisma.project.aggregate({
            _sum: { balanceAmount: true },
            where,
          }),
          prisma.project.aggregate({
            _sum: { grossProfit: true },
            where: { ...where, grossProfit: { not: null } },
          }),
        ]);
        return {
          totalValue: totalValue._sum.projectCost || 0,
          totalReceived: totalReceived._sum.totalAmountReceived || 0,
          totalOutstanding: totalOutstanding._sum.balanceAmount || 0,
          totalProfit: totalProfit._sum.grossProfit || 0,
        };
      })(),
    ]);

    // Where clauses for FY series and pipeline (used by batch below)
    const whereFYSeriesMgmt = getRevenueWhere(where);
    const pipelineWhereBaseMgmt = {
      projectCost: { not: null },
      projectStatus: { not: ProjectStatus.LOST },
    };
    const pipelineWhereFYMgmt = { ...where, ...pipelineWhereBaseMgmt };
    const pipelineWhereForTilesMgmt = { ...where, ...pipelineWhereBaseMgmt };

    // Batch 2: all queries that depend only on where (no cross-dependencies)
    const [
      projectValueByType,
      revenueBySalespersonMgmt,
      pipelineByLeadSourceRaw,
      pipelineByTypeRaw,
      projectValueByFY,
      profitByFY,
      capacityByFY,
      pipelineByFY,
      lostRowsMgmt,
      totalPipelineResult,
      pipelineCapacityResult,
      projectsByStatusRawMgmt,
      availingLoanCount,
      pendingSubsidyCount,
      profitabilityData,
      availingLoanByBankRawMgmt,
      avgDaysByStatusMgmt,
      projectsByPaymentStatus,
    ] = await Promise.all([
      aggregateProjectsByCustomerType(getRevenueWhere(where)),
      prisma.project.groupBy({
        by: ['salespersonId'],
        where: getRevenueWhere({ ...where, salespersonId: { not: null } }),
        _sum: { projectCost: true },
        _count: { id: true },
      }),
      prisma.project.groupBy({
        by: ['leadSource'],
        where: { ...getPipelineWhere(where), leadSource: { not: null } },
        _sum: { projectCost: true },
        _count: { id: true },
      }),
      aggregateProjectsByCustomerType(getPipelineWhere(where)),
      prisma.project.groupBy({
        by: ['year'],
        where: whereFYSeriesMgmt,
        _sum: { projectCost: true },
      }),
      prisma.project.groupBy({
        by: ['year'],
        where: { ...whereFYSeriesMgmt, grossProfit: { not: null } },
        _sum: { grossProfit: true },
      }),
      prisma.project.groupBy({
        by: ['year'],
        where: { ...whereFYSeriesMgmt, systemCapacity: { not: null } },
        _sum: { systemCapacity: true },
      }),
      prisma.project.groupBy({
        by: ['year'],
        where: pipelineWhereFYMgmt,
        _sum: { projectCost: true },
      }),
      loadLostOrderValueRows(where as Prisma.ProjectWhereInput),
      prisma.project.aggregate({
        where: pipelineWhereForTilesMgmt,
        _sum: { projectCost: true },
      }),
      prisma.project.aggregate({
        where: { ...where, projectStatus: { not: ProjectStatus.LOST }, systemCapacity: { not: null } },
        _sum: { systemCapacity: true },
      }),
      prisma.project.groupBy({
        by: ['projectStatus'],
        where,
        _count: { id: true },
      }),
      prisma.project.count({
        where: { ...where, projectStatus: { not: ProjectStatus.LOST }, availingLoan: true },
      }),
      prisma.project.count({
        where: {
          ...where,
          type: ProjectType.SUBSIDY,
          projectStatus: ProjectStatus.COMPLETED,
        },
      }),
      prisma.project.findMany({
        where: { ...where, projectStatus: { not: ProjectStatus.LOST }, profitability: { not: null } },
        include: {
          customer: {
            select: { firstName: true, customerName: true },
          },
        },
        orderBy: { profitability: 'desc' },
        take: 50,
      }),
      prisma.project.groupBy({
        by: ['financingBank'],
        where: { ...where, availingLoan: true, financingBank: { not: null } },
        _count: { id: true },
      }),
      computeAvgDaysByProjectStatus(where),
      buildProjectsByPaymentStatus(where as Prisma.ProjectWhereInput),
    ]);

    const totalPipeline = totalPipelineResult;
    const lostByYearMgmt = lostOrderValueByYear(lostRowsMgmt);
    const lostOrderValue = sumLostOrderValue(lostRowsMgmt);

    const valueByTypeWithPercentage = withChartPercentages(projectValueByType);

    // Revenue by salesperson (revenueBySalespersonMgmt from batch above)
    let revenueBySalesperson: Array<{ salespersonId: string | null; salespersonName: string; revenue: number; projectCount: number }> = [];
    if (revenueBySalespersonMgmt.length > 0) {
      const salespersonIds = revenueBySalespersonMgmt
        .map((r) => r.salespersonId)
        .filter((id): id is string => id !== null);
      const salespeopleMgmt = await prisma.user.findMany({
        where: { id: { in: salespersonIds } },
        select: { id: true, name: true },
      });
      revenueBySalesperson = revenueBySalespersonMgmt.map((r) => ({
        salespersonId: r.salespersonId,
        salespersonName: salespeopleMgmt.find((s) => s.id === r.salespersonId)?.name || 'Unknown',
        revenue: r._sum.projectCost || 0,
        projectCount: r._count.id,
      }));
    }

    // Pipeline by lead source (pipelineByLeadSourceRaw from batch above)
    const pipelineByLeadSource = pipelineByLeadSourceRaw.map((item) => {
      let label = '';
      switch (item.leadSource) {
        case LeadSource.WEBSITE: label = 'Website'; break;
        case LeadSource.REFERRAL: label = 'Referral'; break;
        case LeadSource.GOOGLE: label = 'Google'; break;
        case LeadSource.CHANNEL_PARTNER: label = 'Channel Partner'; break;
        case LeadSource.DIGITAL_MARKETING: label = 'Digital Marketing'; break;
        case LeadSource.SALES: label = 'Sales'; break;
        case LeadSource.MANAGEMENT_CONNECT: label = 'Management Connect'; break;
        case LeadSource.OTHER: label = 'Other'; break;
        default: label = item.leadSource || 'Unknown';
      }
      return {
        leadSource: item.leadSource,
        leadSourceLabel: label,
        pipeline: item._sum.projectCost || 0,
        projectCount: item._count.id,
      };
    });
    pipelineByLeadSource.sort((a, b) => b.pipeline - a.pipeline);

    const pipelineByTypeWithPercentage = withChartPercentages(pipelineByTypeRaw);

    // Combine the data by financial year (projectValueByFY, profitByFY, capacityByFY, pipelineByFY from batch above)
    const allFYs = new Set([
      ...projectValueByFY.map((item) => item.year),
      ...profitByFY.map((item) => item.year),
      ...capacityByFY.map((item) => item.year),
      ...pipelineByFY.map((item) => item.year),
      ...lostRowsMgmt.map((item) => item.year),
    ]);

    let projectValueProfitByFY: ProjectValueProfitFYRow[] = Array.from(allFYs)
      .sort()
      .map((fy) => ({
        fy,
        totalProjectValue: projectValueByFY.find((item) => item.year === fy)?._sum.projectCost || 0,
        totalProfit: profitByFY.find((item) => item.year === fy)?._sum.grossProfit || 0,
        totalCapacity: capacityByFY.find((item) => item.year === fy)?._sum.systemCapacity || 0,
        totalPipeline: pipelineByFY.find((item) => item.year === fy)?._sum.projectCost || 0,
        lostOrderValue: lostByYearMgmt.get(fy) || 0,
      }));

    projectValueProfitByFY = await appendPreviousFYToProjectValueProfitByFY(
      fyFilters,
      projectValueProfitByFY,
      {},
      'full'
    );

    // Projects by Stage / Execution Status (totalPipeline, projectsByStatusRawMgmt from batch above)
    let projectsByStatus = buildProjectsByStatus(
      projectsByStatusRawMgmt.map((r) => ({ status: r.projectStatus, _count: r._count.id }))
    );
    projectsByStatus = mergeProjectsByStatusAvgDays(projectsByStatus, avgDaysByStatusMgmt);

    // Open Deals = Lead, Site Survey, Proposal (for Management/Admin tile)
    const openDealsCount = countFromStatusGroupBy(projectsByStatusRawMgmt, [
      ProjectStatus.LEAD,
      ProjectStatus.SITE_SURVEY,
      ProjectStatus.PROPOSAL,
    ]);

    const lostProjectsCount = countFromStatusGroupBy(
      projectsByStatusRawMgmt,
      ProjectStatus.LOST,
    );

    // Availing Loan count and profitabilityData from batch above

    // Map to word cloud data - use firstName (required), profitability from Sales & Commercial section
    const wordCloudData = profitabilityData.map((p) => {
      // First Name from Customer (fallback to customerName if firstName is empty)
      const firstName = p.customer?.firstName?.trim();
      const text = firstName || p.customer?.customerName?.trim() || 'Unknown';
      
      // Profitability from Sales & Commercial section
      const profitability = p.profitability || 0;
      
      return {
        text: text || 'Unknown',
        value: profitability,
      };
    });

    // Availing Loan by Bank (availingLoanByBankRawMgmt from batch above)
    const availingLoanByBank = buildAvailingLoanByBank(availingLoanByBankRawMgmt);

    // When one FY and quarter/month selected: same period in previous year for YoY
    let previousYearSamePeriod: PreviousYearSamePeriodPayload | null = null;
    if (fyFilters.length === 1 && (quarterFilters.length > 0 || monthFilters.length > 0)) {
      const previousFY = getPreviousFY(fyFilters[0]);
      if (previousFY) {
        const baseWhereMgmt: any = {};
        const wherePrev = applyDateFilters(baseWhereMgmt, [previousFY], monthFilters, quarterFilters);
        const revenueWherePrev = getRevenueWhere(wherePrev);
        const pipelineWherePrev = {
          ...wherePrev,
          projectCost: { not: null },
          projectStatus: { not: ProjectStatus.LOST },
          OR: [
            { projectStage: null },
            { projectStage: ProjectStage.SURVEY },
            { projectStage: ProjectStage.PROPOSAL },
          ],
        };
        const [prevCapacity, prevRevenue, prevProfit, prevPipeline, prevConversionPipe, prevLostRows] =
          await Promise.all([
          prisma.project.aggregate({
            where: { ...revenueWherePrev, systemCapacity: { not: null } },
            _sum: { systemCapacity: true },
          }),
          prisma.project.aggregate({
            where: revenueWherePrev,
            _sum: { projectCost: true },
          }),
          prisma.project.aggregate({
            where: { ...revenueWherePrev, grossProfit: { not: null } },
            _sum: { grossProfit: true },
          }),
          prisma.project.aggregate({
            where: pipelineWherePrev,
            _sum: { projectCost: true },
          }),
          prisma.project.aggregate({
            where: { ...wherePrev, ...DASHBOARD_PIPELINE_WHERE_BASE },
            _sum: { projectCost: true },
          }),
          loadLostOrderValueRows(wherePrev),
        ]);
        previousYearSamePeriod = {
          totalCapacity: prevCapacity._sum.systemCapacity ?? 0,
          totalRevenue: prevRevenue._sum.projectCost ?? 0,
          totalProfit: prevProfit._sum.grossProfit ?? 0,
          totalPipeline: prevPipeline._sum.projectCost ?? 0,
          conversionPipeline: prevConversionPipe._sum.projectCost ?? 0,
          lostOrderValue: sumLostOrderValue(prevLostRows),
        };
      }
    }

    const zenithExplorerProjects: Awaited<ReturnType<typeof loadZenithExplorerProjects>> = [];

    res.json({
      sales,
      operations,
      finance,
      totalPipeline: totalPipeline._sum.projectCost || 0,
      lostOrderValue,
      pipelineCapacityKW: pipelineCapacityResult._sum.systemCapacity || 0,
      previousYearSamePeriod,
      projectValueByType: valueByTypeWithPercentage,
      projectValueProfitByFY,
      wordCloudData,
      projectsByPaymentStatus,
      availingLoanCount,
      pendingSubsidyCount,
      availingLoanByBank,
      revenueBySalesperson,
      pipeline: { atRisk: openDealsCount },
      pipelineByLeadSource,
      pipelineByType: pipelineByTypeWithPercentage,
      lostProjectsCount,
      projectsByStatus,
      zenithExplorerProjects,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

const LOST_DEALS_EXPORT_MIME: Record<string, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

function queryStringList(value: unknown): string[] {
  if (!value) return [];
  return (Array.isArray(value) ? value : [value]).map(String);
}

function lostDealsPeriodLabel(fyFilters: string[], quarterFilters: string[], monthFilters: string[]): string {
  const parts: string[] = [];
  if (fyFilters.length) parts.push(fyFilters.map((f) => `FY${f}`).join(', '));
  else parts.push('All years');
  if (quarterFilters.length) parts.push(quarterFilters.join(', '));
  if (monthFilters.length) parts.push(monthFilters.join(', '));
  return parts.join(' · ');
}

/**
 * Lost Deals analytics — Admin & Management only.
 * Money uses projectCost on LOST rows; never merges into pipeline/revenue helpers.
 * Win-rate denominator = won (Confirmed / Installation / Completed / Subsidy Credited) + lost in the same FY/date scope.
 */
async function loadLostDealsPayload(req: Request): Promise<
  | { ok: false; status: 403; error: string }
  | {
      ok: true;
      payload: LostDealsExportPayload & {
        projects: Array<LostDealsExportPayload['projects'][number] & { id: string }>;
      };
      sellerLabel: string;
      exportedBy: string;
      periodLabel: string;
    }
> {
  const role = req.user?.role;
  if (role !== UserRole.ADMIN && role !== UserRole.MANAGEMENT) {
    return {
      ok: false,
      status: 403,
      error: 'Access denied. Lost Deals analytics is available only to Admin and Management.',
    };
  }

  const fyFilters = queryStringList(req.query.fy);
  const monthFilters = queryStringList(req.query.month);
  const quarterFilters = queryStringList(req.query.quarter);
  const salespersonId =
    typeof req.query.salespersonId === 'string' ? req.query.salespersonId.trim() : '';

  const baseWhere: Record<string, unknown> = {};
  if (salespersonId) baseWhere.salespersonId = salespersonId;
  const where = applyDateFilters(baseWhere, fyFilters, monthFilters, quarterFilters);

  const wonStatuses: ProjectStatus[] = [
    ProjectStatus.CONFIRMED,
    ProjectStatus.UNDER_INSTALLATION,
    ProjectStatus.COMPLETED,
    ProjectStatus.COMPLETED_SUBSIDY_CREDITED,
  ];

  const [lostProjects, wonAgg] = await Promise.all([
    prisma.project.findMany({
      where: { ...where, projectStatus: ProjectStatus.LOST },
      select: {
        id: true,
        slNo: true,
        year: true,
        projectCost: true,
        lostReason: true,
        lostToCompetitionReason: true,
        lostOtherReason: true,
        lostDate: true,
        confirmationDate: true,
        salespersonId: true,
        salesperson: { select: { id: true, name: true } },
        customer: { select: { customerName: true } },
      },
      orderBy: [{ slNo: 'asc' }],
    }),
    prisma.project.aggregate({
      where: { ...where, projectStatus: { in: wonStatuses } },
      _count: { _all: true },
      _sum: { projectCost: true },
    }),
  ]);

  const lostCount = lostProjects.length;
  const lostValue = lostProjects.reduce((s, p) => s + (Number(p.projectCost) || 0), 0);
  const wonCount = wonAgg._count._all;
  const wonValue = Number(wonAgg._sum.projectCost) || 0;
  const denomCount = wonCount + lostCount;
  const denomValue = wonValue + lostValue;
  const winRateCount = denomCount > 0 ? (wonCount / denomCount) * 100 : null;
  const winRateValue = denomValue > 0 ? (wonValue / denomValue) * 100 : null;
  const uncategorizedCount = lostProjects.filter((p) => !p.lostReason).length;

  const reasonMap = new Map<string, { count: number; value: number }>();
  const competitionMap = new Map<string, { count: number; value: number }>();
  const salesMap = new Map<
    string,
    { id: string | null; name: string; count: number; value: number }
  >();
  const fyMap = new Map<string, { count: number; value: number }>();

  for (const p of lostProjects) {
    const value = Number(p.projectCost) || 0;
    const reasonKey = p.lostReason ?? 'UNCATEGORIZED';
    const r = reasonMap.get(reasonKey) ?? { count: 0, value: 0 };
    r.count += 1;
    r.value += value;
    reasonMap.set(reasonKey, r);

    if (p.lostReason === LostReason.LOST_TO_COMPETITION) {
      const sub = p.lostToCompetitionReason ?? 'UNCATEGORIZED';
      const c = competitionMap.get(sub) ?? { count: 0, value: 0 };
      c.count += 1;
      c.value += value;
      competitionMap.set(sub, c);
    }

    const spId = p.salespersonId ?? '';
    const spName = p.salesperson?.name?.trim() || 'Unassigned';
    const spKey = spId || '__unassigned__';
    const s = salesMap.get(spKey) ?? { id: p.salespersonId, name: spName, count: 0, value: 0 };
    s.count += 1;
    s.value += value;
    salesMap.set(spKey, s);

    const fy = (p.year && String(p.year).trim()) || 'Unknown';
    const f = fyMap.get(fy) ?? { count: 0, value: 0 };
    f.count += 1;
    f.value += value;
    fyMap.set(fy, f);
  }

  const byReason = Array.from(reasonMap.entries())
    .map(([reason, v]) => ({ reason, count: v.count, value: v.value }))
    .sort((a, b) => b.value - a.value);

  const byCompetitionSubtype = Array.from(competitionMap.entries())
    .map(([subtype, v]) => ({ subtype, count: v.count, value: v.value }))
    .sort((a, b) => b.value - a.value);

  const bySalesperson = Array.from(salesMap.values()).sort((a, b) => b.value - a.value);

  const byFy = Array.from(fyMap.entries())
    .map(([fy, v]) => ({ fy, count: v.count, value: v.value }))
    .sort((a, b) => String(a.fy).localeCompare(String(b.fy)));

  const peSets = await loadPeArtifactFlagSets(lostProjects.map((p) => p.id));

  let sellerLabel = 'All sellers';
  if (salespersonId) {
    const seller = await prisma.user.findUnique({
      where: { id: salespersonId },
      select: { name: true, email: true },
    });
    sellerLabel = seller?.name?.trim() || seller?.email || 'Seller';
  }

  return {
    ok: true,
    payload: {
      summary: {
        lostCount,
        lostValue,
        wonCount,
        wonValue,
        winRateCount,
        winRateValue,
        uncategorizedCount,
      },
      byReason,
      byCompetitionSubtype,
      bySalesperson,
      byFy,
      projects: lostProjects.map((p) => ({
        id: p.id,
        slNo: p.slNo,
        customerName: p.customer?.customerName ?? null,
        salespersonName: p.salesperson?.name ?? null,
        year: p.year,
        projectCost: p.projectCost == null ? null : Number(p.projectCost),
        lostReason: p.lostReason,
        lostToCompetitionReason: p.lostToCompetitionReason,
        lostOtherReason: p.lostOtherReason,
        lostDate: p.lostDate?.toISOString() ?? null,
        confirmationDate: p.confirmationDate?.toISOString() ?? null,
        peReady:
          peDocumentStatusFromFlags(peArtifactFlagsForProject(p.id, peSets)) ===
          'proposal-ready',
      })),
    },
    sellerLabel,
    exportedBy: req.user?.email || '',
    periodLabel: lostDealsPeriodLabel(fyFilters, quarterFilters, monthFilters),
  };
}

router.get('/lost-deals', authenticate, async (req: Request, res: Response) => {
  try {
    const loaded = await loadLostDealsPayload(req);
    if (!loaded.ok) {
      return res.status(loaded.status).json({ error: loaded.error });
    }
    res.json(loaded.payload);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/lost-deals/export/:format', authenticate, async (req: Request, res: Response) => {
  const format = String(req.params.format || '').toLowerCase();
  if (format !== 'xlsx' && format !== 'pdf' && format !== 'pptx') {
    return res.status(400).json({ error: 'Format must be xlsx, pdf, or pptx' });
  }
  try {
    const loaded = await loadLostDealsPayload(req);
    if (!loaded.ok) {
      return res.status(loaded.status).json({ error: loaded.error });
    }
    const meta = {
      sellerLabel: loaded.sellerLabel,
      exportedBy: loaded.exportedBy,
      periodLabel: loaded.periodLabel,
      generatedAt: new Date().toISOString(),
    };
    const basename = lostDealsExportBasename(meta);
    let buffer: Buffer;
    if (format === 'xlsx') buffer = buildLostDealsExcelBuffer(loaded.payload, meta);
    else if (format === 'pdf') buffer = await buildLostDealsPdfBuffer(loaded.payload, meta);
    else buffer = await buildLostDealsPptxBuffer(loaded.payload, meta);

    res.setHeader('Content-Type', LOST_DEALS_EXPORT_MIME[format]);
    res.setHeader('Content-Disposition', `attachment; filename="${basename}.${format}"`);
    res.send(buffer);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to export Lost Deals';
    console.error('Lost Deals export failed:', error);
    res.status(500).json({ error: message });
  }
});

// Proposal Engine status dashboard summary
// Accessible only to Sales (own projects), Management, and Admin.
router.get('/proposal-engine-status', authenticate, async (req: Request, res: Response) => {
  try {
    const role = req.user?.role;
    const userId = req.user?.id;
    const allowedRoles: UserRole[] = [UserRole.SALES, UserRole.MANAGEMENT, UserRole.ADMIN];
    if (!role || !allowedRoles.includes(role)) {
      return res.status(403).json({
        error: 'Access denied. This dashboard is available only to Sales, Management, and Admin roles.',
      });
    }

    const fyFilters = req.query.fy ? (Array.isArray(req.query.fy) ? req.query.fy : [req.query.fy]) as string[] : [];
    const monthFilters = req.query.month ? (Array.isArray(req.query.month) ? req.query.month : [req.query.month]) as string[] : [];
    const quarterFilters = req.query.quarter ? (Array.isArray(req.query.quarter) ? req.query.quarter : [req.query.quarter]) as string[] : [];

    const baseWhere: any = {};
    if (role === UserRole.SALES) {
      baseWhere.salespersonId = userId;
    }
    const where = applyDateFilters(baseWhere, fyFilters, monthFilters, quarterFilters);

    const projects = await prisma.project.findMany({
      where,
      select: {
        id: true,
        projectCost: true,
        projectStatus: true,
      },
    });

    if (projects.length === 0) {
      return res.json({
        rows: [
          {
            key: 'proposal-ready',
            label: 'PE Ready',
            count: 0,
            crmOrderValue: 0,
            peOrderValueExGst: 0,
            projectIds: [] as string[],
          },
          {
            key: 'draft',
            label: 'PE Draft',
            count: 0,
            crmOrderValue: 0,
            peOrderValueExGst: 0,
            projectIds: [] as string[],
          },
          {
            key: 'not-started',
            label: 'PE Not Yet Created',
            count: 0,
            crmOrderValue: 0,
            peOrderValueExGst: 0,
            projectIds: [] as string[],
          },
          {
            key: 'rest',
            label: 'Rest',
            count: 0,
            crmOrderValue: 0,
            peOrderValueExGst: 0,
            projectIds: [] as string[],
          },
        ],
      });
    }

    const projectIds = projects.map((p) => p.id);
    const crmOrderValueByProjectId = new Map(
      projects.map((p) => [p.id, toPositiveNumber(p.projectCost)])
    );

    // One costing query for both existence + PE order value (previously ran twice).
    const [selections, costingSheets, boms, rois, proposals] = await Promise.all([
      prisma.pESelectedProject.findMany({
        where: { projectId: { in: projectIds } },
        select: { projectId: true },
      }),
      prisma.pECostingSheet.findMany({
        where: { projectId: { in: projectIds } },
        select: { projectId: true, items: true, marginPct: true, grandTotal: true, showGst: true, savedAt: true },
        orderBy: { savedAt: 'desc' },
      }),
      prisma.pEBomSheet.findMany({
        where: { projectId: { in: projectIds } },
        select: { projectId: true },
      }),
      prisma.pERoiResult.findMany({
        where: { projectId: { in: projectIds } },
        select: { projectId: true },
      }),
      prisma.pEProposal.findMany({
        where: { projectId: { in: projectIds } },
        select: { projectId: true },
      }),
    ]);

    const selectedSet = new Set(selections.map((s) => s.projectId));
    const hasCosting = new Set(costingSheets.map((r) => r.projectId));
    const hasBom = new Set(boms.map((r) => r.projectId));
    const hasRoi = new Set(rois.map((r) => r.projectId));
    const hasProposal = new Set(proposals.map((r) => r.projectId));

    const latestCostingByProjectId = new Map<string, typeof costingSheets[number]>();
    for (const row of costingSheets) {
      if (!latestCostingByProjectId.has(row.projectId)) {
        latestCostingByProjectId.set(row.projectId, row);
      }
    }

    const metrics: Record<PeBucketKey, { count: number; crmOrderValue: number; peOrderValueExGst: number }> = {
      'proposal-ready': { count: 0, crmOrderValue: 0, peOrderValueExGst: 0 },
      draft: { count: 0, crmOrderValue: 0, peOrderValueExGst: 0 },
      'not-started': { count: 0, crmOrderValue: 0, peOrderValueExGst: 0 },
      rest: { count: 0, crmOrderValue: 0, peOrderValueExGst: 0 },
    };
    const projectIdsByBucket: Record<PeBucketKey, string[]> = {
      'proposal-ready': [],
      draft: [],
      'not-started': [],
      rest: [],
    };

    for (const project of projects) {
      const projectId = project.id;
      let bucket: PeBucketKey | null = null;

      if (selectedSet.has(projectId)) {
        const hasAny =
          hasCosting.has(projectId) ||
          hasBom.has(projectId) ||
          hasRoi.has(projectId) ||
          hasProposal.has(projectId);
        const allFour =
          hasCosting.has(projectId) &&
          hasBom.has(projectId) &&
          hasRoi.has(projectId) &&
          hasProposal.has(projectId);

        bucket = allFour ? 'proposal-ready' : hasAny ? 'draft' : 'not-started';
      } else {
        const isEligibleForProposalCreation =
          project.projectStatus === ProjectStatus.PROPOSAL ||
          project.projectStatus === ProjectStatus.CONFIRMED;
        // "Rest" should include only eligible candidates for proposal creation.
        bucket = isEligibleForProposalCreation ? 'rest' : null;
      }

      if (!bucket) continue;
      projectIdsByBucket[bucket].push(projectId);
      metrics[bucket].count += 1;
      metrics[bucket].crmOrderValue += crmOrderValueByProjectId.get(projectId) ?? 0;

      const latestCosting = latestCostingByProjectId.get(projectId);
      if (latestCosting && bucket !== 'rest') {
        metrics[bucket].peOrderValueExGst += computePeOrderValueExGstFromCosting({
          items: latestCosting.items,
          marginPct: latestCosting.marginPct,
          grandTotal: latestCosting.grandTotal,
          showGst: latestCosting.showGst,
        });
      }
    }

    return res.json({
      rows: [
        {
          key: 'proposal-ready',
          label: 'PE Ready',
          ...metrics['proposal-ready'],
          projectIds: projectIdsByBucket['proposal-ready'],
        },
        { key: 'draft', label: 'PE Draft', ...metrics.draft, projectIds: projectIdsByBucket.draft },
        {
          key: 'not-started',
          label: 'PE Not Yet Created',
          ...metrics['not-started'],
          projectIds: projectIdsByBucket['not-started'],
        },
        { key: 'rest', label: 'Rest', ...metrics.rest, projectIds: projectIdsByBucket.rest },
      ],
    });
  } catch (error: any) {
    console.error('[PE dashboard] Error:', error);
    return res.status(500).json({ error: error.message || 'Failed to fetch Proposal Engine dashboard data' });
  }
});

// Revenue by Lead Source Analytics Endpoint
// Accessible to ADMIN, MANAGEMENT, SALES, OPERATIONS, and FINANCE
router.get('/revenue-by-lead-source', authenticate, async (req: Request, res: Response) => {
  try {
    const role = req.user?.role;
    const userId = req.user?.id;

    const allowedRoles = [UserRole.ADMIN, UserRole.MANAGEMENT, UserRole.SALES, UserRole.OPERATIONS, UserRole.FINANCE];
    if (!role || !allowedRoles.includes(role)) {
      return res.status(403).json({ error: 'Access denied. This endpoint is only available to Admin, Management, Sales, Operations, and Finance roles.' });
    }

    // Parse query parameters for FY, Quarter and Month filters (dashboard tiles only)
    const fyFilters = req.query.fy ? (Array.isArray(req.query.fy) ? req.query.fy : [req.query.fy]) as string[] : [];
    const monthFilters = req.query.month ? (Array.isArray(req.query.month) ? req.query.month : [req.query.month]) as string[] : [];
    const quarterFilters = req.query.quarter ? (Array.isArray(req.query.quarter) ? req.query.quarter : [req.query.quarter]) as string[] : [];

    // Build base where clause
    const baseWhere: any = {};
    
    // For SALES users, filter by their salespersonId
    if (role === UserRole.SALES) {
      baseWhere.salespersonId = userId;
    }

    // Apply FY, quarter and month filters using existing helper function
    const where = applyDateFilters(baseWhere, fyFilters, monthFilters, quarterFilters);

    // Get revenue filter: Only confirmed/completed projects
    // Statuses: CONFIRMED, UNDER_INSTALLATION, COMPLETED, COMPLETED_SUBSIDY_CREDITED
    const revenueWhere = getRevenueWhere(where);

    // Group by leadSource and sum projectCost (revenue)
    // Using Prisma groupBy for safe aggregation
    const revenueByLeadSource = await prisma.project.groupBy({
      by: ['leadSource'],
      where: {
        ...revenueWhere,
        leadSource: { not: null }, // Exclude projects without lead source
      },
      _sum: {
        projectCost: true, // Sum of orderValue (revenue)
      },
      _count: {
        id: true, // Count of projects per lead source
      },
    });

    // Format response data with readable lead source labels
    const formattedData = revenueByLeadSource.map((item) => {
      let label = '';
      switch (item.leadSource) {
        case LeadSource.WEBSITE:
          label = 'Website';
          break;
        case LeadSource.REFERRAL:
          label = 'Referral';
          break;
        case LeadSource.GOOGLE:
          label = 'Google';
          break;
        case LeadSource.CHANNEL_PARTNER:
          label = 'Channel Partner';
          break;
        case LeadSource.DIGITAL_MARKETING:
          label = 'Digital Marketing';
          break;
        case LeadSource.SALES:
          label = 'Sales';
          break;
        case LeadSource.MANAGEMENT_CONNECT:
          label = 'Management Connect';
          break;
        case LeadSource.OTHER:
          label = 'Other';
          break;
        default:
          label = item.leadSource || 'Unknown';
      }

      return {
        leadSource: item.leadSource,
        leadSourceLabel: label,
        revenue: item._sum.projectCost || 0,
        projectCount: item._count.id,
      };
    });

    // Sort by revenue descending
    formattedData.sort((a, b) => b.revenue - a.revenue);

    res.json({
      revenueByLeadSource: formattedData,
      totalRevenue: formattedData.reduce((sum, item) => sum + item.revenue, 0),
      totalProjects: formattedData.reduce((sum, item) => sum + item.projectCount, 0),
    });
  } catch (error: any) {
    console.error('[Revenue by Lead Source API] Error:', error);
    res.status(500).json({ error: error.message || 'Failed to fetch revenue by lead source' });
  }
});

const ZENITH_PIPELINE_STATUSES: ProjectStatus[] = [
  ProjectStatus.LEAD,
  ProjectStatus.SITE_SURVEY,
  ProjectStatus.PROPOSAL,
  ProjectStatus.CONFIRMED,
];

const ZENITH_FINANCE_EARLY_OR_LOST: ProjectStatus[] = [
  ProjectStatus.LEAD,
  ProjectStatus.SITE_SURVEY,
  ProjectStatus.PROPOSAL,
  ProjectStatus.LOST,
];

function dashboardDateFiltersFromQuery(req: { query: Record<string, unknown> }) {
  const fyFilters = req.query.fy
    ? ((Array.isArray(req.query.fy) ? req.query.fy : [req.query.fy]) as string[])
    : [];
  const monthFilters = req.query.month
    ? ((Array.isArray(req.query.month) ? req.query.month : [req.query.month]) as string[])
    : [];
  const quarterFilters = req.query.quarter
    ? ((Array.isArray(req.query.quarter) ? req.query.quarter : [req.query.quarter]) as string[])
    : [];
  return { fyFilters, monthFilters, quarterFilters };
}

/** Lightweight explorer rows for Zenith / brand charts — not attached to KPI dashboard payloads. */
router.get('/zenith-explorer', authenticate, async (req: Request, res: Response) => {
  try {
    const { fyFilters, monthFilters, quarterFilters } = dashboardDateFiltersFromQuery(req);
    const baseWhere: Record<string, unknown> = {};
    if (req.user?.role === UserRole.SALES) {
      baseWhere.salespersonId = req.user.id;
    }
    const where = applyDateFilters(baseWhere, fyFilters, monthFilters, quarterFilters);
    const zenithExplorerProjects = await loadZenithExplorerProjects(where as Prisma.ProjectWhereInput);
    res.json({ zenithExplorerProjects });
  } catch (error: unknown) {
    console.error('[dashboard] zenith-explorer:', error);
    res.status(500).json({ error: 'Failed to load explorer projects' });
  }
});

/** Role-specific “Your Focus” data for Zenith (KPI strip → funnel). */
router.get('/zenith-focus', authenticate, async (req: Request, res: Response) => {
  try {
    const role = req.user?.role;
    const userId = req.user?.id;
    if (!role || !userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const fyFilters = req.query.fy ? (Array.isArray(req.query.fy) ? req.query.fy : [req.query.fy]) as string[] : [];
    const monthFilters = req.query.month
      ? (Array.isArray(req.query.month) ? req.query.month : [req.query.month]) as string[]
      : [];
    const quarterFilters = req.query.quarter
      ? (Array.isArray(req.query.quarter) ? req.query.quarter : [req.query.quarter]) as string[]
      : [];

    const baseWhere: any = {};
    const where = applyDateFilters(baseWhere, fyFilters, monthFilters, quarterFilters);

    const buildSalesPipeline = async (scope: 'self' | 'all') => {
      const w: any = {
        ...where,
        projectStatus: { in: ZENITH_PIPELINE_STATUSES },
      };
      if (scope === 'self') w.salespersonId = userId;

      const projects = await prisma.project.findMany({
        where: w,
        select: {
          id: true,
          slNo: true,
          projectStatus: true,
          projectCost: true,
          createdAt: true,
          updatedAt: true,
          stageEnteredAt: true,
          expectedCommissioningDate: true,
          confirmationDate: true,
          advanceReceived: true,
          leadSource: true,
          paymentStatus: true,
          balanceAmount: true,
          lastPaymentDate: true,
          salespersonId: true,
          salesperson: { select: { name: true } },
          customer: { select: { customerName: true } },
          projectRemarks: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } },
        },
        orderBy: { updatedAt: 'asc' },
        take: 80,
      });

      const now = Date.now();
      const rows = projects.map((p) => {
        const remarkAt = p.projectRemarks[0]?.createdAt?.getTime() ?? 0;
        const lastTs = Math.max(p.updatedAt.getTime(), remarkAt);
        const daysSinceActivity = Math.floor((now - lastTs) / 86400000);
        const salespersonName =
          p.salesperson?.name?.trim() || (p.salespersonId ? '—' : 'Unassigned');
        return {
          projectId: p.id,
          projectSerialNumber: p.slNo,
          customerName: p.customer?.customerName?.trim() || '—',
          stage: PROJECT_STATUS_LABELS[p.projectStatus] || p.projectStatus,
          dealValue: p.projectCost ?? 0,
          daysSinceActivity,
          expectedCloseDate: p.expectedCommissioningDate?.toISOString() ?? null,
          confirmationDate: p.confirmationDate?.toISOString() ?? null,
          advanceReceived: p.advanceReceived ?? 0,
          leadSource: p.leadSource ?? null,
          paymentStatus: p.paymentStatus ?? null,
          balanceAmount: p.balanceAmount ?? null,
          lastPaymentDate: p.lastPaymentDate?.toISOString() ?? null,
          lastRemarkAt: p.projectRemarks[0]?.createdAt?.toISOString() ?? null,
          createdAt: p.createdAt.toISOString(),
          updatedAt: p.updatedAt.toISOString(),
          stageEnteredAt: p.stageEnteredAt?.toISOString() ?? null,
          salespersonId: p.salespersonId,
          salespersonName,
        };
      });
      const followUpNeeded = rows.filter((r) => r.daysSinceActivity > 7).length;
      return { rows, followUpNeeded };
    };

    const buildFinanceRadar = async () => {
      const receivingWhere: any = {
        ...where,
        projectCost: { gt: 0 },
        projectStatus: { notIn: ZENITH_FINANCE_EARLY_OR_LOST },
      };

      const [outstandingAgg, settled, subsidyPendingCount, overdueList, collectedAgg, subsidyValAgg, recentPaymentProjects] =
        await Promise.all([
          prisma.project.aggregate({
            where: {
              ...receivingWhere,
              paymentStatus: { in: [PaymentStatus.PENDING, PaymentStatus.PARTIAL] },
            },
            _sum: { balanceAmount: true },
          }),
          prisma.project.findMany({
            where: {
              ...where,
              balanceAmount: 0,
              totalAmountReceived: { gt: 0 },
              confirmationDate: { not: null },
              lastPaymentDate: { not: null },
            },
            select: { confirmationDate: true, lastPaymentDate: true },
            take: 120,
          }),
          // Same as Projects `pendingSubsidy=true` / Zenith KPI: Subsidy segment + Completed
          // (awaiting subsidy credit — not COMPLETED_SUBSIDY_CREDITED).
          prisma.project.count({
            where: {
              ...where,
              type: ProjectType.SUBSIDY,
              projectStatus: ProjectStatus.COMPLETED,
            },
          }),
          prisma.project.findMany({
            where: {
              ...receivingWhere,
              paymentStatus: { in: [PaymentStatus.PENDING, PaymentStatus.PARTIAL] },
              balanceAmount: { gt: 0 },
              confirmationDate: { not: null },
            },
            select: {
              id: true,
              slNo: true,
              balanceAmount: true,
              confirmationDate: true,
              totalAmountReceived: true,
              projectCost: true,
              projectStatus: true,
              paymentStatus: true,
              salespersonId: true,
              salesperson: { select: { name: true } },
              customer: { select: { customerName: true, phone: true, email: true } },
            },
            orderBy: { balanceAmount: 'desc' },
            take: 200,
          }),
          prisma.project.aggregate({
            where: getRevenueWhere(where),
            _sum: { totalAmountReceived: true },
          }),
          prisma.project.aggregate({
            where: {
              ...where,
              type: ProjectType.SUBSIDY,
              projectStatus: ProjectStatus.COMPLETED,
            },
            _sum: { projectCost: true },
          }),
          prisma.project.findMany({
            where: {
              ...where,
              projectCost: { gt: 0 },
              OR: [
                { advanceReceivedDate: { not: null } },
                { payment1Date: { not: null } },
                { payment2Date: { not: null } },
                { payment3Date: { not: null } },
                { lastPaymentDate: { not: null } },
              ],
            },
            select: {
              id: true,
              slNo: true,
              paymentStatus: true,
              projectStatus: true,
              advanceReceived: true,
              advanceReceivedDate: true,
              payment1: true,
              payment1Date: true,
              payment2: true,
              payment2Date: true,
              payment3: true,
              payment3Date: true,
              lastPayment: true,
              lastPaymentDate: true,
              salespersonId: true,
              salesperson: { select: { name: true } },
              customer: { select: { customerName: true } },
            },
            orderBy: { updatedAt: 'desc' },
            take: 40,
          }),
        ]);

      let sumDays = 0;
      let nCol = 0;
      for (const p of settled) {
        if (!p.confirmationDate || !p.lastPaymentDate) continue;
        const d = (p.lastPaymentDate.getTime() - p.confirmationDate.getTime()) / 86400000;
        if (d >= 0 && d < 4000) {
          sumDays += d;
          nCol++;
        }
      }
      const avgCollectionDays = nCol > 0 ? Math.round((sumDays / nCol) * 10) / 10 : null;
      const totalOutstanding = outstandingAgg._sum.balanceAmount ?? 0;
      const collectedTotal = collectedAgg._sum.totalAmountReceived ?? 0;
      const subsidyPendingValue = subsidyValAgg._sum.projectCost ?? 0;

      const overdueTop5 = overdueList.map((p) => {
        const conf = p.confirmationDate!;
        const daysOverdue = Math.max(0, Math.floor((Date.now() - conf.getTime()) / 86400000));
        const salespersonName =
          p.salesperson?.name?.trim() || (p.salespersonId ? '—' : 'Unassigned');
        return {
          projectId: p.id,
          projectSerialNumber: p.slNo,
          customerName: p.customer?.customerName?.trim() || '—',
          amount: p.balanceAmount ?? 0,
          dueSince: conf.toISOString(),
          daysOverdue,
          customerPhone: p.customer?.phone?.trim() || null,
          customerEmail: p.customer?.email?.trim() || null,
          orderValue: p.projectCost ?? 0,
          amountPaid: p.totalAmountReceived ?? 0,
          projectStatus: p.projectStatus,
          paymentStatus: p.paymentStatus,
          salespersonId: p.salespersonId,
          salespersonName,
        };
      });

      const ageingBucketsMap = {
        '0-30': { id: '0-30' as const, label: '0–30d', count: 0, amount: 0 },
        '31-60': { id: '31-60' as const, label: '31–60d', count: 0, amount: 0 },
        '61-90': { id: '61-90' as const, label: '61–90d', count: 0, amount: 0 },
        '90+': { id: '90+' as const, label: '90d+', count: 0, amount: 0 },
      };
      const nowMs = Date.now();
      for (const p of overdueList) {
        const conf = p.confirmationDate;
        if (!conf) continue;
        const days = Math.max(0, Math.floor((nowMs - conf.getTime()) / 86400000));
        const amt = p.balanceAmount ?? 0;
        if (days <= 30) {
          ageingBucketsMap['0-30'].count += 1;
          ageingBucketsMap['0-30'].amount += amt;
        } else if (days <= 60) {
          ageingBucketsMap['31-60'].count += 1;
          ageingBucketsMap['31-60'].amount += amt;
        } else if (days <= 90) {
          ageingBucketsMap['61-90'].count += 1;
          ageingBucketsMap['61-90'].amount += amt;
        } else {
          ageingBucketsMap['90+'].count += 1;
          ageingBucketsMap['90+'].amount += amt;
        }
      }
      const ageingBuckets = Object.values(ageingBucketsMap);

      const monthlySlots: {
        label: string;
        year: number;
        month: number;
        collected: number;
        outstanding: number;
      }[] = [];
      const anchor = new Date();
      for (let i = 5; i >= 0; i--) {
        const d = new Date(anchor.getFullYear(), anchor.getMonth() - i, 1);
        monthlySlots.push({
          label: d.toLocaleString('en-IN', { month: 'short' }),
          year: d.getFullYear(),
          month: d.getMonth(),
          collected: 0,
          outstanding: 0,
        });
      }
      for (const p of overdueList) {
        const conf = p.confirmationDate;
        if (!conf) continue;
        const idx = monthlySlots.findIndex((m) => m.month === conf.getMonth() && m.year === conf.getFullYear());
        if (idx === -1) continue;
        monthlySlots[idx].collected += p.totalAmountReceived ?? 0;
        monthlySlots[idx].outstanding += p.balanceAmount ?? 0;
      }
      const monthlyCollections = monthlySlots.map((m) => ({
        label: m.label,
        collected: Math.round(m.collected),
        outstanding: Math.round(m.outstanding),
      }));

      type LatestPaymentEvent = {
        projectId: string;
        projectSerialNumber: number | null;
        customerName: string;
        salespersonName: string;
        amount: number;
        receivedAt: string;
        installmentType: 'ADVANCE' | 'PAYMENT_1' | 'PAYMENT_2' | 'PAYMENT_3' | 'LAST_PAYMENT';
        paymentStatus: PaymentStatus | null;
        projectStatus: ProjectStatus;
      };
      const paymentEvents: LatestPaymentEvent[] = [];
      const pushEvent = (
        p: typeof recentPaymentProjects[number],
        installmentType: LatestPaymentEvent['installmentType'],
        amount: unknown,
        date: Date | null | undefined,
      ) => {
        if (!date) return;
        const amt = Number(amount ?? 0);
        if (!Number.isFinite(amt) || amt <= 0) return;
        paymentEvents.push({
          projectId: p.id,
          projectSerialNumber: typeof p.slNo === 'number' ? p.slNo : null,
          customerName: p.customer?.customerName?.trim() || '—',
          salespersonName: p.salesperson?.name?.trim() || (p.salespersonId ? '—' : 'Unassigned'),
          amount: amt,
          receivedAt: date.toISOString(),
          installmentType,
          paymentStatus: p.paymentStatus ?? PaymentStatus.PENDING,
          projectStatus: p.projectStatus,
        });
      };
      for (const p of recentPaymentProjects) {
        pushEvent(p, 'ADVANCE', p.advanceReceived, p.advanceReceivedDate);
        pushEvent(p, 'PAYMENT_1', p.payment1, p.payment1Date);
        pushEvent(p, 'PAYMENT_2', p.payment2, p.payment2Date);
        pushEvent(p, 'PAYMENT_3', p.payment3, p.payment3Date);
        pushEvent(p, 'LAST_PAYMENT', p.lastPayment, p.lastPaymentDate);
      }
      paymentEvents.sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt));
      const latestPayments = paymentEvents.slice(0, 10);

      return {
        totalOutstanding,
        avgCollectionDays,
        subsidyPendingCount,
        overdueTop5,
        latestPayments,
        ageingBuckets,
        monthlyCollections,
        donut: {
          collected: collectedTotal,
          outstanding: totalOutstanding,
          subsidyPending: subsidyPendingValue,
        },
      };
    };

    const buildInstallPulse = async () => {
      const projects = await prisma.project.findMany({
        where: {
          ...where,
          projectStatus: { in: [ProjectStatus.CONFIRMED, ProjectStatus.UNDER_INSTALLATION] },
        },
        select: {
          id: true,
          slNo: true,
          systemCapacity: true,
          expectedCommissioningDate: true,
          stageEnteredAt: true,
          confirmationDate: true,
          installationCompletionDate: true,
          projectStatus: true,
          remarks: true,
          internalNotes: true,
          customer: { select: { customerName: true } },
          salesperson: { select: { name: true } },
          installations: {
            orderBy: { updatedAt: 'desc' },
            take: 1,
            select: {
              startDate: true,
              completionDate: true,
              status: true,
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
        take: 150,
      });

      const now = Date.now();
      const rows = projects.map((p) => {
        const inst = p.installations[0];
        /** Prefer Installation row; else dates many teams only set on the project. */
        const inferredStart = inst?.startDate ?? p.stageEnteredAt ?? p.confirmationDate ?? null;
        const salespersonName = p.salesperson?.name?.trim() || '—';
        const startDate = inferredStart?.toISOString() ?? null;
        /**
         * Expected column: primary field is expectedCommissioningDate. Many projects only have
         * installationCompletionDate filled (Project Lifecycle — no separate commissioning input was exposed).
         */
        const expectedEnd = p.expectedCommissioningDate ?? p.installationCompletionDate ?? null;
        const expected = expectedEnd?.toISOString() ?? null;

        const installCompleted =
          !!inst?.completionDate ||
          inst?.status === InstallationStatus.COMPLETED ||
          !!p.installationCompletionDate;

        const remarksTrim = (p.remarks ?? '').trim();
        const internalTrim = (p.internalNotes ?? '').trim();
        const lastNote = remarksTrim || internalTrim || null;

        /** Past expected end only counts as overdue while install is still open (matches UI progress rules). */
        const overdue =
          !installCompleted && !!expectedEnd && now > expectedEnd.getTime();

        return {
          projectId: p.id,
          projectSerialNumber: p.slNo,
          customerName: p.customer?.customerName?.trim() || '—',
          kW: p.systemCapacity ?? null,
          salespersonName,
          startDate,
          expectedCompletion: expected,
          /** UI recomputes progress; kept for sort fallback only */
          percentComplete: installCompleted ? 100 : null,
          overdue,
          projectStatus: p.projectStatus,
          lastNote,
        };
      });

      let sumAge = 0;
      let nAge = 0;
      for (const p of projects) {
        const inst = p.installations[0];
        const inferredStart = inst?.startDate ?? p.stageEnteredAt ?? p.confirmationDate ?? null;
        if (inferredStart) {
          sumAge += (now - inferredStart.getTime()) / 86400000;
          nAge++;
        }
      }
      const avgInstallationDays = nAge > 0 ? Math.round((sumAge / nAge) * 10) / 10 : null;
      const delayedCount = rows.filter((r) => r.overdue).length;

      return { rows, avgInstallationDays, delayedCount };
    };

    const buildSupportQueue = async (scope: 'self' | 'all') => {
      const ticketWhere: Record<string, unknown> = {
        status: { in: [SupportTicketStatus.OPEN, SupportTicketStatus.IN_PROGRESS] },
      };
      if (scope === 'self') {
        ticketWhere.project = { salespersonId: userId };
      }

      const hubWhere = {
        ...ticketWhere,
        source: SupportTicketSource.CONSUMER_APP,
      };

      // Cap row scan for overdue detection; exact open/hub totals via count.
      const SUPPORT_QUEUE_SCAN_CAP = 400;
      const [tickets, open, hubOpen] = await Promise.all([
        prisma.supportTicket.findMany({
          where: ticketWhere,
          take: SUPPORT_QUEUE_SCAN_CAP,
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            ticketNumber: true,
            title: true,
            source: true,
            status: true,
            createdAt: true,
            projectId: true,
            project: {
              select: {
                slNo: true,
                customer: { select: { customerName: true } },
              },
            },
            activities: {
              orderBy: { createdAt: 'desc' },
              take: 1,
              select: { createdAt: true, followUpDate: true },
            },
          },
        }),
        prisma.supportTicket.count({ where: ticketWhere }),
        prisma.supportTicket.count({ where: hubWhere }),
      ]);

      let overdue = 0;
      const overdueTickets: Array<{
        ticketId: string
        ticketNumber: string
        title: string
        projectId: string
        projectSerialNumber: number | null
        customerName: string
        source: string
      }> = [];

      for (const t of tickets) {
        if (isSupportTicketOverdue(t)) {
          overdue += 1;
          overdueTickets.push({
            ticketId: t.id,
            ticketNumber: t.ticketNumber,
            title: t.title,
            projectId: t.projectId,
            projectSerialNumber: t.project.slNo ?? null,
            customerName: t.project.customer?.customerName?.trim() || '—',
            source: t.source,
          });
        }
      }

      overdueTickets.sort((a, b) => a.ticketNumber.localeCompare(b.ticketNumber));

      return {
        open,
        overdue,
        hubOpen,
        overdueTickets: overdueTickets.slice(0, 5),
      };
    };

    if (role === UserRole.SALES) {
      const [salesPipeline, lifecycleBrandGaps, supportQueue, dataSenseGaps] = await Promise.all([
        buildSalesPipeline('self'),
        loadLifecycleBrandGaps(where as Prisma.ProjectWhereInput, { salespersonId: userId }),
        buildSupportQueue('self'),
        loadDataSenseGaps(where as Prisma.ProjectWhereInput, { salespersonId: userId }),
      ]);
      return res.json({ focusKind: 'SALES', salesPipeline, lifecycleBrandGaps, supportQueue, dataSenseGaps });
    }

    if (role === UserRole.FINANCE) {
      const financeRadar = await buildFinanceRadar();
      return res.json({ focusKind: 'FINANCE', financeRadar });
    }

    if (role === UserRole.OPERATIONS) {
      const [installPulse, lifecycleBrandGaps, supportQueue] = await Promise.all([
        buildInstallPulse(),
        loadLifecycleBrandGaps(where as Prisma.ProjectWhereInput),
        buildSupportQueue('all'),
      ]);
      return res.json({ focusKind: 'OPERATIONS', installPulse, lifecycleBrandGaps, supportQueue });
    }

    if (role === UserRole.MANAGEMENT || role === UserRole.ADMIN) {
      const [salesPipeline, financeRadar, installPulse, lifecycleBrandGaps, supportQueue, dataSenseGaps] = await Promise.all([
        buildSalesPipeline('all'),
        buildFinanceRadar(),
        buildInstallPulse(),
        role === UserRole.ADMIN
          ? loadLifecycleBrandGaps(where as Prisma.ProjectWhereInput)
          : Promise.resolve([]),
        buildSupportQueue('all'),
        loadDataSenseGaps(where as Prisma.ProjectWhereInput),
      ]);
      return res.json({
        focusKind: 'MANAGEMENT',
        salesPipeline,
        financeRadar,
        installPulse,
        supportQueue,
        dataSenseGaps,
        ...(role === UserRole.ADMIN ? { lifecycleBrandGaps } : {}),
      });
    }

    return res.json({ focusKind: 'NONE' });
  } catch (error: any) {
    console.error('[zenith-focus]', error);
    res.status(500).json({ error: error.message || 'Failed to load Zenith focus' });
  }
});

const zenithNlLimiter = rateLimit(60, 10 * 60 * 1000);

/**
 * Zenith Natural Language Ask — Sales / Management / Admin / Operations / Finance.
 * Claude (Anthropic) maps question → typed intent; numbers come from deterministic Prisma aggregates.
 */
router.post(
  '/zenith-nl-query',
  authenticate,
  zenithNlLimiter,
  async (req: Request, res: Response) => {
    try {
      const role = req.user?.role;
      const userId = req.user?.id;
      const allowed: UserRole[] = [
        UserRole.SALES,
        UserRole.MANAGEMENT,
        UserRole.ADMIN,
        UserRole.OPERATIONS,
        UserRole.FINANCE,
      ];
      if (!role || !userId || !allowed.includes(role)) {
        return res.status(403).json({
          error: 'Zenith Ask is not available for your role.',
        });
      }

      const question = typeof req.body?.question === 'string' ? req.body.question : '';
      const fyFilters = Array.isArray(req.body?.fy)
        ? (req.body.fy as unknown[]).map(String).filter(Boolean)
        : typeof req.body?.fy === 'string' && req.body.fy
          ? [String(req.body.fy)]
          : [];
      const monthFilters = Array.isArray(req.body?.month)
        ? (req.body.month as unknown[]).map(String).filter(Boolean)
        : typeof req.body?.month === 'string' && req.body.month
          ? [String(req.body.month)]
          : [];
      const quarterFilters = Array.isArray(req.body?.quarter)
        ? (req.body.quarter as unknown[]).map(String).filter(Boolean)
        : typeof req.body?.quarter === 'string' && req.body.quarter
          ? [String(req.body.quarter)]
          : [];

      const priorRaw = req.body?.prior as
        | { question?: unknown; metric?: unknown; filters?: unknown }
        | null
        | undefined;
      const prior =
        priorRaw &&
        typeof priorRaw.question === 'string' &&
        typeof priorRaw.metric === 'string'
          ? {
              question: priorRaw.question.slice(0, 500),
              metric: priorRaw.metric.slice(0, 80),
              filters: parseZenithNlPriorFilters(priorRaw.filters),
            }
          : null;

      const commandBarDates = {
        selectedFYs: fyFilters,
        selectedQuarters: quarterFilters,
        selectedMonths: monthFilters,
      };
      // YoY / QoQ / vs-last before single-period relative dates (avoid collapsing to one period only).
      const periodCompare = parsePeriodCompare(question);
      let dateFilter = commandBarDates;
      let relative: { phrase: string } | null = null;
      let compareDateFilter: typeof commandBarDates | null = null;
      let dateSource: 'command_bar' | 'question' | 'default' = 'command_bar';
      if (periodCompare) {
        dateFilter = periodCompare.primary;
        compareDateFilter = periodCompare.prior;
        relative = { phrase: periodCompare.phrase };
        dateSource = 'question';
      } else {
        const matchCommandBar = req.body?.matchCommandBar === true;
        let preferredDefault: AskDefaultPeriod | null = null;
        if (!matchCommandBar) {
          try {
            preferredDefault = (await getUserAskPreferences(userId)).defaultPeriod;
          } catch {
            preferredDefault = null;
          }
        }
        const resolved = resolveAskDateFilter(
          question,
          commandBarDates,
          new Date(),
          preferredDefault,
          { matchCommandBar },
        );
        dateFilter = resolved.dateFilter;
        if (resolved.relative) {
          relative = { phrase: resolved.relative.phrase };
          dateSource = 'question';
        } else if (resolved.defaulted) {
          relative = { phrase: resolved.defaultPhrase || 'this FY' };
          dateSource = 'default';
        } else {
          dateSource = 'command_bar';
        }
      }
      const effectiveDateFilter = {
        selectedFYs: dateFilter.selectedFYs,
        selectedQuarters: dateFilter.selectedQuarters,
        selectedMonths: dateFilter.selectedMonths,
        source: dateSource,
        ...(relative?.phrase ? { phrase: relative.phrase } : {}),
      };

      const baseWhere: Record<string, unknown> = {};
      if (role === UserRole.SALES) {
        baseWhere.salespersonId = userId;
      }
      const where = applyDateFilters(
        baseWhere,
        dateFilter.selectedFYs,
        dateFilter.selectedMonths,
        dateFilter.selectedQuarters,
      );
      const compareWhere = compareDateFilter
        ? (applyDateFilters(
            { ...baseWhere },
            compareDateFilter.selectedFYs,
            compareDateFilter.selectedMonths,
            compareDateFilter.selectedQuarters,
          ) as Prisma.ProjectWhereInput)
        : undefined;

      const askStarted = Date.now();
      console.info('[zenith-nl-query]', {
        event: 'ask_submitted',
        role,
        userId,
        relativeDate: relative?.phrase || null,
        periodCompare: Boolean(periodCompare),
      });
      logZenithAskEvent({
        userId,
        role,
        event: 'ask_submitted',
        summary: {
          relativeDate: relative?.phrase || null,
          hasPrior: Boolean(prior),
          qLen: question.trim().length,
        },
        req,
      });

      const result = await runZenithNlQuery({
        question,
        role,
        userId,
        where: where as Prisma.ProjectWhereInput,
        compareWhere,
        compareMeta: periodCompare
          ? {
              mode: periodCompare.mode,
              primaryFy: periodCompare.primaryFy,
              priorFy: periodCompare.priorFy,
              primaryQuarter: periodCompare.primaryQuarter,
              priorQuarter: periodCompare.priorQuarter,
              focus: periodCompare.focus,
            }
          : undefined,
        dateFilter,
        effectiveDateFilter,
        prior,
      });

      const ms = Date.now() - askStarted;
      if (!result.ok && result.clarify) {
        logZenithAskEvent({
          userId,
          role,
          event: 'ask_clarify',
          summary: {
            ms,
            relativeDate: relative?.phrase || null,
            question: String(result.question || '').slice(0, 240),
            miss: true,
          },
          req,
        });
      } else if (result.ok && result.kind === 'metric') {
        logZenithAskEvent({
          userId,
          role,
          event: 'ask_success',
          summary: {
            ms,
            metric: result.intent.metric,
            chipMatch: Boolean(result.chipMatch),
            relativeDate: relative?.phrase || null,
          },
          req,
        });
        // Cross-device Ask history (best-effort; never fail the answer).
        try {
          await persistUserAskHistory({
            userId,
            question: result.question,
            insight: result.insight,
            metric: result.intent.metric,
          });
        } catch (histErr) {
          console.warn('[zenith-ask-history] persist failed', histErr);
        }
      } else if (result.ok && result.kind === 'action') {
        logZenithAskEvent({
          userId,
          role,
          event: 'ask_action',
          summary: {
            ms,
            action: result.action,
            chipMatch: Boolean(result.chipMatch),
          },
          req,
        });
      }

      const remaining = (req as Request & { rateLimitRemaining?: number }).rateLimitRemaining;
      const limit = (req as Request & { rateLimitLimit?: number }).rateLimitLimit;
      return res.json({
        ...result,
        quota:
          typeof remaining === 'number' && typeof limit === 'number'
            ? { remaining, limit, windowMinutes: 10 }
            : undefined,
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '';
      if (req.user?.id && req.user?.role) {
        logZenithAskEvent({
          userId: req.user.id,
          role: req.user.role,
          event: 'ask_error',
          summary: { message: msg.slice(0, 200) },
          req,
        });
      }
      if (msg === 'ANTHROPIC_API_KEY_MISSING') {
        return res.status(503).json({
          error:
            'Zenith Ask is not configured. Set ANTHROPIC_API_KEY on the API server to enable natural-language analytics.',
        });
      }
      if (error instanceof Error && error.name === 'ZenithNlClaudeError') {
        console.error('[zenith-nl-query]', error.message);
        return res.status(502).json({ error: error.message });
      }
      console.error('[zenith-nl-query]', error);
      return res.status(500).json({ error: 'Failed to run Zenith Ask' });
    }
  },
);

/**
 * Role example chips with a live customer name from this user’s book.
 */
router.get(
  '/zenith-ask-examples',
  authenticate,
  async (req: Request, res: Response) => {
    try {
      const role = req.user?.role;
      const userId = req.user?.id;
      const allowed: UserRole[] = [
        UserRole.SALES,
        UserRole.MANAGEMENT,
        UserRole.ADMIN,
        UserRole.OPERATIONS,
        UserRole.FINANCE,
      ];
      if (!role || !userId || !allowed.includes(role)) {
        return res.status(403).json({ error: 'Forbidden' });
      }
      const live = await loadLiveAskBook(userId, role);
      const prefs = await getUserAskPreferences(userId);
      const roleChips = suggestedQuestionsForRole(role, live);
      const playbooks = playbookAsksForRole(role);
      return res.json({
        chips: mergeFavoriteAskChips(prefs.favoriteQuestions, roleChips, 8),
        more: moreQuestionsForRole(role, live),
        playbooks,
        preferences: prefs,
        customerName: live.customerName,
        slNo: live.slNo,
      });
    } catch (error) {
      console.error('[zenith-ask-examples]', error);
      return res.status(500).json({ error: 'Failed to load Ask examples' });
    }
  },
);

/**
 * Cross-device Zenith Ask preferences (default period + favorite chips).
 */
router.get(
  '/zenith-ask-preferences',
  authenticate,
  async (req: Request, res: Response) => {
    try {
      const role = req.user?.role;
      const userId = req.user?.id;
      const allowed: UserRole[] = [
        UserRole.SALES,
        UserRole.MANAGEMENT,
        UserRole.ADMIN,
        UserRole.OPERATIONS,
        UserRole.FINANCE,
      ];
      if (!role || !userId || !allowed.includes(role)) {
        return res.status(403).json({ error: 'Forbidden' });
      }
      const preferences = await getUserAskPreferences(userId);
      return res.json({ preferences, playbooks: playbookAsksForRole(role) });
    } catch (error) {
      console.error('[zenith-ask-preferences]', error);
      return res.status(500).json({ error: 'Failed to load Ask preferences' });
    }
  },
);

router.put(
  '/zenith-ask-preferences',
  authenticate,
  async (req: Request, res: Response) => {
    try {
      const role = req.user?.role;
      const userId = req.user?.id;
      const allowed: UserRole[] = [
        UserRole.SALES,
        UserRole.MANAGEMENT,
        UserRole.ADMIN,
        UserRole.OPERATIONS,
        UserRole.FINANCE,
      ];
      if (!role || !userId || !allowed.includes(role)) {
        return res.status(403).json({ error: 'Forbidden' });
      }
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const patch: {
        defaultPeriod?: AskDefaultPeriod;
        favoriteQuestions?: string[];
      } = {};
      if (body.defaultPeriod !== undefined) {
        if (!isAskDefaultPeriod(body.defaultPeriod)) {
          return res.status(400).json({ error: 'Invalid defaultPeriod' });
        }
        patch.defaultPeriod = body.defaultPeriod;
      }
      if (body.favoriteQuestions !== undefined) {
        if (!Array.isArray(body.favoriteQuestions)) {
          return res.status(400).json({ error: 'favoriteQuestions must be an array' });
        }
        patch.favoriteQuestions = body.favoriteQuestions;
      }
      const preferences = await upsertUserAskPreferences(userId, patch);
      return res.json({ preferences });
    } catch (error) {
      console.error('[zenith-ask-preferences put]', error);
      return res.status(500).json({ error: 'Failed to save Ask preferences' });
    }
  },
);

/**
 * Cross-device Ask history for the signed-in user (last N successful metric asks).
 */
router.get(
  '/zenith-ask-history',
  authenticate,
  async (req: Request, res: Response) => {
    try {
      const role = req.user?.role;
      const userId = req.user?.id;
      const allowed: UserRole[] = [
        UserRole.SALES,
        UserRole.MANAGEMENT,
        UserRole.ADMIN,
        UserRole.OPERATIONS,
        UserRole.FINANCE,
      ];
      if (!role || !userId || !allowed.includes(role)) {
        return res.status(403).json({ error: 'Forbidden' });
      }
      const items = await listUserAskHistory(userId);
      return res.json({ items });
    } catch (error) {
      console.error('[zenith-ask-history]', error);
      return res.status(500).json({ error: 'Failed to load Ask history' });
    }
  },
);

const ZENITH_ASK_CLIENT_EVENTS = new Set([
  'ask_chip_click',
  'ask_open_projects',
  'ask_catalog_pick',
]);

/**
 * Client-side Ask product events (chip click, drill-down, catalog pick).
 * Server already logs submit / success / clarify / error from /zenith-nl-query.
 */
router.post(
  '/zenith-ask-event',
  authenticate,
  rateLimit(60, 10 * 60 * 1000),
  async (req: Request, res: Response) => {
    try {
      const role = req.user?.role;
      const userId = req.user?.id;
      const allowed: UserRole[] = [
        UserRole.SALES,
        UserRole.MANAGEMENT,
        UserRole.ADMIN,
        UserRole.OPERATIONS,
        UserRole.FINANCE,
      ];
      if (!role || !userId || !allowed.includes(role)) {
        return res.status(403).json({ error: 'Forbidden' });
      }
      const event = typeof req.body?.event === 'string' ? req.body.event.trim() : '';
      if (!ZENITH_ASK_CLIENT_EVENTS.has(event)) {
        return res.status(400).json({ error: 'Unsupported Ask event' });
      }
      const props =
        req.body?.props && typeof req.body.props === 'object' && !Array.isArray(req.body.props)
          ? (req.body.props as Record<string, unknown>)
          : {};
      logZenithAskEvent({
        userId,
        role,
        event,
        summary: {
          metric: typeof props.metric === 'string' ? props.metric.slice(0, 80) : undefined,
          source: typeof props.source === 'string' ? props.source.slice(0, 40) : undefined,
          chipMatch: typeof props.chipMatch === 'boolean' ? props.chipMatch : undefined,
          href: typeof props.href === 'string' ? props.href.slice(0, 200) : undefined,
        },
        req,
      });
      return res.status(204).send();
    } catch {
      return res.status(500).json({ error: 'Failed to record event' });
    }
  },
);

/**
 * Admin/Management: recent Ask adoption counts from SecurityAuditLog.
 */
router.get(
  '/zenith-ask-stats',
  authenticate,
  async (req: Request, res: Response) => {
    try {
      const role = req.user?.role;
      if (role !== UserRole.ADMIN && role !== UserRole.MANAGEMENT) {
        return res.status(403).json({ error: 'Forbidden' });
      }
      const daysRaw = Number(req.query.days);
      const days = Number.isFinite(daysRaw) ? Math.min(90, Math.max(1, Math.floor(daysRaw))) : 7;
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      const rows = await prisma.securityAuditLog.groupBy({
        by: ['actionType', 'role'],
        where: {
          entityType: 'ZenithAsk',
          createdAt: { gte: since },
          actionType: { startsWith: 'zenith_ask_' },
        },
        _count: { id: true },
      });
      const byEvent: Record<string, number> = {};
      const byRole: Record<string, number> = {};
      for (const r of rows) {
        const event = r.actionType.replace(/^zenith_/, '');
        byEvent[event] = (byEvent[event] || 0) + r._count.id;
        byRole[r.role] = (byRole[r.role] || 0) + r._count.id;
      }
      const submitted = byEvent.ask_submitted || 0;
      const clarify = byEvent.ask_clarify || 0;
      const uniqueRows = await prisma.securityAuditLog.findMany({
        where: {
          entityType: 'ZenithAsk',
          createdAt: { gte: since },
          actionType: 'zenith_ask_submitted',
        },
        distinct: ['userId'],
        select: { userId: true, role: true },
      });
      const uniqueByRole: Record<string, number> = {};
      for (const u of uniqueRows) {
        uniqueByRole[u.role] = (uniqueByRole[u.role] || 0) + 1;
      }
      const rolePack: Record<string, string> = {
        SALES: 'Sales copilot',
        OPERATIONS: 'Ops copilot',
        FINANCE: 'Finance copilot',
        MANAGEMENT: 'Management copilot',
        ADMIN: 'Admin copilot',
      };
      // Mine clarify questions → candidates for new exact chips (CHIP_INTENT_BY_NORM).
      const clarifyLogs = await prisma.securityAuditLog.findMany({
        where: {
          entityType: 'ZenithAsk',
          createdAt: { gte: since },
          actionType: 'zenith_ask_clarify',
        },
        select: { summary: true },
        take: 500,
        orderBy: { createdAt: 'desc' },
      });
      const clarifyCounts = new Map<string, number>();
      for (const row of clarifyLogs) {
        if (!row.summary) continue;
        try {
          const parsed = JSON.parse(row.summary) as { question?: unknown };
          const q = typeof parsed.question === 'string' ? parsed.question.trim() : '';
          if (q.length < 4) continue;
          const key = q.toLowerCase().replace(/\s+/g, ' ');
          clarifyCounts.set(key, (clarifyCounts.get(key) || 0) + 1);
        } catch {
          /* ignore malformed */
        }
      }
      const topClarifyQuestions = [...clarifyCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 25)
        .map(([question, count]) => ({ question, count }));
      return res.json({
        days,
        since: since.toISOString(),
        byEvent,
        byRole,
        uniqueUsers: uniqueRows.length,
        uniqueByRole,
        rolePack,
        clarifyRate: submitted > 0 ? Math.round((clarify / submitted) * 1000) / 10 : null,
        topClarifyQuestions,
      });
    } catch (error) {
      console.error('[zenith-ask-stats]', error);
      return res.status(500).json({ error: 'Failed to load Ask stats' });
    }
  },
);

export default router;
