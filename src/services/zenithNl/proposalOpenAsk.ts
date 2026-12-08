import { Prisma, UserRole } from '@prisma/client';
import prisma from '../../prisma';
import {
  loadPeArtifactFlagSets,
  peArtifactFlagsForProject,
  peDocumentStatusFromFlags,
} from '../../utils/peProjectArtifactFlags';
import { getAskCustomerDisplayName } from '../../utils/customerRecord';
import type { ZenithNlIntent, ZenithNlMetric, ZenithNlViz } from './catalog';
import { metricAllowedForRole } from './catalog';
import { isConfidentNameMatch, rankNameMatches } from './nameFuzzy';
import { wantsPeDealList } from './askActions';

const METRIC: ZenithNlMetric = 'proposal_open_lookup';

const PE_OPEN_ROLES: UserRole[] = [
  UserRole.ADMIN,
  UserRole.MANAGEMENT,
  UserRole.SALES,
  UserRole.OPERATIONS,
];

function norm(q: string): string {
  return q
    .trim()
    .toLowerCase()
    .replace(/[''′']/g, "'")
    .replace(/\s+/g, ' ');
}

function customerLabel(c: {
  customerType?: string | null;
  prefix?: string | null;
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  customerName?: string | null;
  companyName?: string | null;
} | null): string {
  return getAskCustomerDisplayName(c);
}

function customerNameFields(c: {
  customerType?: string | null;
  prefix?: string | null;
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  customerName?: string | null;
  companyName?: string | null;
} | null): Array<string | null | undefined> {
  return [
    c?.customerName,
    c?.companyName,
    c?.firstName,
    c?.middleName,
    c?.lastName,
    customerLabel(c),
  ];
}

function peStatusLabel(status: 'not-started' | 'draft' | 'proposal-ready'): string {
  if (status === 'proposal-ready') return 'PE Ready';
  if (status === 'draft') return 'Draft';
  return 'Not started';
}

function parseSlNo(q: string): number | null {
  const m =
    q.match(/\b(?:sl\s*no\.?|sl\.?|project\s*#|#)\s*(\d{1,8})\b/) ||
    q.match(/\bsl\s*(\d{1,8})\b/);
  if (!m?.[1]) return null;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Strip open/proposal chrome → customer name for fuzzy match. */
export function extractProposalOpenName(question: string): string | null {
  const q = norm(question);
  const name = q
    .replace(/\b(open|draft|show|generate|view|launch)\b/g, ' ')
    .replace(/\b(the|a|an)\b/g, ' ')
    .replace(/\b(proposal|proposals|pe)\b/g, ' ')
    .replace(/\b(for|on|of|from|in|to|project|engine|dashboard)\b/g, ' ')
    .replace(/\bsl\s*\d+\b/g, ' ')
    .replace(/['']s\b/g, '') // AhmedUnni's → AhmedUnni
    .replace(/['']/g, '')
    .replace(/[.?!]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!name || name.length < 2) return null;
  if (
    /^(the|my|our|all|this|a|an|project|projects|proposal|proposals|status|details?|customer)$/.test(
      name,
    )
  ) {
    return null;
  }
  return name;
}

/**
 * “Open AhmedUnni's proposal” / “show Rosa Suja proposal” → proposal_open_lookup
 */
export function matchProposalOpenIntent(
  question: string,
  role: UserRole,
): ZenithNlIntent | null {
  if (!PE_OPEN_ROLES.includes(role)) return null;
  if (!metricAllowedForRole(METRIC, role)) return null;
  const q = norm(question);
  if (!q || q.length < 6) return null;
  if (wantsPeDealList(q)) return null;
  if (/\b(engine\s+buckets?|missing\s+bom|status\s+breakdown)\b/.test(q)) return null;
  if (/\b(list|which|find|how many|count)\b/.test(q) && !/\bopen\b/.test(q)) return null;

  const looksOpen =
    (/\b(open|draft|show|generate|view|launch)\b/.test(q) && /\b(proposal|pe)\b/.test(q)) ||
    /\b(proposal|pe)\s+(for|of)\b/.test(q) ||
    /^[a-z][a-z0-9.\s'-]{1,40}'?s?\s+proposal$/.test(q) ||
    /^[a-z][a-z0-9.\s'-]{1,40}\s+proposal$/.test(q);

  if (!looksOpen) return null;

  const sl = parseSlNo(q);
  if (sl) {
    return {
      metric: METRIC,
      viz: 'table',
      filters: { search: `SL:${sl}` },
      insightHints: `open proposal SL ${sl}`,
    };
  }

  const name = extractProposalOpenName(question);
  if (!name) return null;

  return {
    metric: METRIC,
    viz: 'table',
    filters: { search: name },
    insightHints: `open proposal ${name}`,
  };
}

type ProjectHit = {
  id: string;
  slNo: number | null;
  projectStatus: string;
  customer: {
    customerType: string | null;
    prefix: string | null;
    firstName: string | null;
    middleName: string | null;
    lastName: string | null;
    customerName: string | null;
    companyName: string | null;
  } | null;
};

const projectSelect = {
  id: true,
  slNo: true,
  projectStatus: true,
  customer: {
    select: {
      customerType: true,
      prefix: true,
      firstName: true,
      middleName: true,
      lastName: true,
      customerName: true,
      companyName: true,
    },
  },
} satisfies Prisma.ProjectSelect;

async function resolveProjectsBySearch(
  raw: string,
  scope: Prisma.ProjectWhereInput,
): Promise<{ projects: ProjectHit[]; ambiguous?: RankedAmbiguous }> {
  const slMatch = raw.match(/^SL:(\d+)$/i) || raw.match(/^(\d+)$/);
  if (slMatch?.[1]) {
    const hit = await prisma.project.findFirst({
      where: { ...scope, slNo: parseInt(slMatch[1], 10) },
      select: projectSelect,
    });
    return { projects: hit ? [hit] : [] };
  }

  const tokens = raw
    .split(/[\s.,'-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 4);
  const nameOr: Prisma.ProjectWhereInput[] = [
    { customer: { customerName: { contains: raw, mode: 'insensitive' } } },
    { customer: { firstName: { contains: raw, mode: 'insensitive' } } },
    { customer: { middleName: { contains: raw, mode: 'insensitive' } } },
    { customer: { lastName: { contains: raw, mode: 'insensitive' } } },
    { customer: { companyName: { contains: raw, mode: 'insensitive' } } },
  ];
  for (const t of tokens) {
    nameOr.push(
      { customer: { customerName: { contains: t, mode: 'insensitive' } } },
      { customer: { firstName: { contains: t, mode: 'insensitive' } } },
      { customer: { middleName: { contains: t, mode: 'insensitive' } } },
      { customer: { lastName: { contains: t, mode: 'insensitive' } } },
      { customer: { companyName: { contains: t, mode: 'insensitive' } } },
    );
  }

  const matches = await prisma.project.findMany({
    where: { ...scope, OR: nameOr },
    select: projectSelect,
    orderBy: { updatedAt: 'desc' },
    take: 40,
  });

  // Always rank contains-hits — a single weak token hit must not auto-win over nearest neighbours.
  if (matches.length >= 1) {
    const rankedHits = rankNameMatches(raw, matches, (p) => customerLabel(p.customer), {
      minScore: 0.55,
      limit: 8,
      getNames: (p) => customerNameFields(p.customer),
    });
    if (rankedHits.length === 1 || isConfidentNameMatch(rankedHits)) {
      const topName = rankedHits[0]!.name;
      const winnerIds = new Set(
        rankedHits
          .filter((r) => r.score >= rankedHits[0]!.score - 0.05)
          .map((r) => r.item.id),
      );
      const byWinnerCustomer = matches.filter((m) => {
        const label = customerLabel(m.customer);
        return (
          winnerIds.has(m.id) ||
          normalizeLoose(label) === normalizeLoose(topName) ||
          normalizeLoose(m.customer?.customerName || '') === normalizeLoose(topName) ||
          normalizeLoose(m.customer?.companyName || '') === normalizeLoose(topName)
        );
      });
      if (byWinnerCustomer.length >= 1) return { projects: byWinnerCustomer };
      return { projects: [rankedHits[0]!.item] };
    }
    if (rankedHits.length > 1) {
      return {
        projects: [],
        ambiguous: rankedHits.map((r) => ({
          project: r.item,
          name: customerLabel(r.item.customer) || r.name,
          score: r.score,
        })),
      };
    }
  }

  const pool = await prisma.project.findMany({
    where: scope,
    select: projectSelect,
    orderBy: { updatedAt: 'desc' },
    take: 800,
  });
  const ranked = rankNameMatches(raw, pool, (p) => customerLabel(p.customer), {
    minScore: 0.62,
    limit: 8,
    getNames: (p) => customerNameFields(p.customer),
  });
  if (ranked.length === 0) return { projects: [] };
  if (isConfidentNameMatch(ranked) || ranked.length === 1) {
    const top = ranked[0]!;
    const same = pool.filter((p) => {
      const label = customerLabel(p.customer);
      return (
        p.id === top.item.id ||
        normalizeLoose(label) === normalizeLoose(top.name) ||
        normalizeLoose(p.customer?.customerName || '') === normalizeLoose(top.name) ||
        normalizeLoose(p.customer?.companyName || '') === normalizeLoose(top.name)
      );
    });
    return { projects: same.length ? same : [top.item] };
  }
  return {
    projects: [],
    ambiguous: ranked.map((r) => ({
      project: r.item,
      name: customerLabel(r.item.customer) || r.name,
      score: r.score,
    })),
  };
}

function normalizeLoose(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

type RankedAmbiguous = Array<{ project: ProjectHit; name: string; score: number }>;

async function buildProposalRows(projects: ProjectHit[]): Promise<{
  rows: Array<Record<string, string | number | null | undefined>>;
  readyCount: number;
  draftCount: number;
}> {
  const ids = projects.map((p) => p.id);
  const [sets, selections] = await Promise.all([
    loadPeArtifactFlagSets(ids),
    prisma.pESelectedProject.findMany({
      where: { projectId: { in: ids } },
      select: { projectId: true },
    }),
  ]);
  const selected = new Set(selections.map((s) => s.projectId));
  let readyCount = 0;
  let draftCount = 0;
  const rows = projects.map((p) => {
    const flags = peArtifactFlagsForProject(p.id, sets);
    const status = peDocumentStatusFromFlags(flags);
    if (status === 'proposal-ready') readyCount += 1;
    if (status === 'draft') draftCount += 1;
    const artifacts = [
      flags.hasCosting ? 'Costing' : null,
      flags.hasBom ? 'BOM' : null,
      flags.hasRoi ? 'ROI' : null,
      flags.hasProposal ? 'Proposal' : null,
      flags.hasRoofLayout ? 'Roof' : null,
    ]
      .filter(Boolean)
      .join(', ');
    return {
      slNo: p.slNo ?? '—',
      customer: customerLabel(p.customer),
      stage: p.projectStatus,
      peStatus: peStatusLabel(status),
      inPe: selected.has(p.id) ? 'Yes' : 'No',
      artifacts: artifacts || '—',
      projectId: p.id,
      href: `pe:${p.id}`,
    };
  });
  return { rows, readyCount, draftCount };
}

export async function execProposalOpenLookup(
  intent: ZenithNlIntent,
  opts?: { salespersonId?: string },
): Promise<{
  viz: ZenithNlViz;
  insight: string;
  projectsHref?: string;
  lookupMiss?: { query: string; suggestions: string[] };
}> {
  const raw = intent.filters?.search?.trim() || '';
  if (!raw) {
    return {
      insight: 'Ask “open proposal for SL 123” or “open AhmedUnni’s proposal”.',
      viz: {
        kind: 'table',
        title: 'Proposal Engine',
        columns: [
          { key: 'slNo', label: 'SL' },
          { key: 'customer', label: 'Customer' },
          { key: 'peStatus', label: 'PE status' },
        ],
        rows: [],
      },
    };
  }

  const scope: Prisma.ProjectWhereInput = opts?.salespersonId
    ? { salespersonId: opts.salespersonId }
    : {};

  const { projects, ambiguous } = await resolveProjectsBySearch(raw, scope);

  if (ambiguous && ambiguous.length > 0) {
    return {
      insight: `No exact match for “${raw.replace(/^SL:/i, '')}”. Did you mean one of these? Tap a row to open that proposal in Proposal Engine.`,
      viz: {
        kind: 'table',
        title: 'Similar names — open proposal',
        columns: [
          { key: 'slNo', label: 'SL' },
          { key: 'customer', label: 'Customer' },
          { key: 'stage', label: 'Stage' },
          { key: 'score', label: 'Match' },
        ],
        rows: ambiguous.map((r) => ({
          slNo: r.project.slNo ?? '—',
          customer: r.name,
          stage: r.project.projectStatus,
          score: `${Math.round(r.score * 100)}%`,
          projectId: r.project.id,
          href: `pe:${r.project.id}`,
        })),
      },
      projectsHref: `pe:${ambiguous[0]!.project.id}`,
    };
  }

  if (projects.length === 0) {
    return {
      insight: `No project found for “${raw.replace(/^SL:/i, '')}”. Try another spelling or an SL number.`,
      viz: {
        kind: 'table',
        title: 'Proposal Engine',
        columns: [
          { key: 'slNo', label: 'SL' },
          { key: 'customer', label: 'Customer' },
          { key: 'peStatus', label: 'PE status' },
        ],
        rows: [],
      },
      lookupMiss: {
        query: raw.replace(/^SL:/i, 'SL '),
        suggestions: [
          'Open proposal for SL 1',
          'List PE Ready deals',
          'Customer details for ' + raw.replace(/^SL:/i, ''),
        ],
      },
    };
  }

  const { rows, readyCount, draftCount } = await buildProposalRows(projects);
  const active = readyCount + draftCount;
  const label = customerLabel(projects[0]!.customer);
  const insight =
    projects.length === 1
      ? `${label} (SL ${projects[0]!.slNo}): PE ${String(rows[0]!.peStatus).toLowerCase()}. Tap the row to open Proposal Engine.`
      : `${label}: ${projects.length} projects — ${active} with active PE work (${readyCount} ready, ${draftCount} draft). Tap a row to open that proposal in Proposal Engine.`;

  return {
    insight,
    viz: {
      kind: 'table',
      title:
        projects.length === 1
          ? `Proposal — ${label}`
          : `Proposals — ${label} (${projects.length})`,
      columns: [
        { key: 'slNo', label: 'SL' },
        { key: 'customer', label: 'Customer' },
        { key: 'stage', label: 'Stage' },
        { key: 'peStatus', label: 'PE status' },
        { key: 'inPe', label: 'In PE' },
        { key: 'artifacts', label: 'Artifacts' },
      ],
      rows,
    },
    projectsHref: projects.length === 1 ? `pe:${projects[0]!.id}` : undefined,
  };
}
