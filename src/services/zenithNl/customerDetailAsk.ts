/**
 * Ask Zenith — customer record lookup + customer list slices.
 */
import {
  CustomerType,
  ProjectStatus,
  SystemType,
  type Customer,
  type Prisma,
  UserRole,
} from '@prisma/client';
import prisma from '../../prisma';
import {
  allEmailsFromCustomer,
  allPhonesFromCustomer,
} from '../../utils/consumerCustomerProfile';
import { getCustomerTypeChartLabel } from '../../utils/customerTypeCharts';
import { formatContactPersonName, parseContactsPayload } from '../../utils/customerContacts';
import type { ZenithNlIntent, ZenithNlViz } from './catalog';
import { metricAllowedForRole } from './catalog';
import { mentionsProposalEngineAsk, systemTypeLabel } from './dimensionFilters';
import { formatProjectStatusLifecycleLabel } from './lifecycleInstallationStatus';
import { isConfidentNameMatch, rankNameMatches } from './nameFuzzy';

const TABLE_CAP = 25;

function formatDate(d: Date | null | undefined): string {
  if (!d) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

function money(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(Math.round(Number(n)));
  } catch {
    return `₹${Math.round(Number(n)).toLocaleString('en-IN')}`;
  }
}

function displayName(c: {
  customerName?: string | null;
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  prefix?: string | null;
  companyName?: string | null;
}): string {
  const parts = [c.prefix, c.firstName, c.middleName, c.lastName]
    .map((p) => p?.trim())
    .filter(Boolean)
    .join(' ')
    .trim();
  if (parts) return parts;
  if (c.companyName?.trim()) return c.companyName.trim();
  return c.customerName?.trim() || 'Unknown';
}

/** Format CRM phone/email JSON arrays and contactNumbers for Ask tables. */
export function formatCustomerPhones(c: {
  phone?: string | null;
  contactNumbers?: string | null;
  contacts?: unknown;
}): string {
  // Prisma Json may already be an array; parseContactsPayload also accepts string JSON.
  const contacts = parseContactsPayload(c.contacts);
  return allPhonesFromCustomer({ ...c, contacts } as Customer).join(', ') || '—';
}

export function formatCustomerEmails(c: {
  email?: string | null;
  contacts?: unknown;
}): string {
  const contacts = parseContactsPayload(c.contacts);
  return allEmailsFromCustomer({ ...c, contacts } as Customer).join(', ') || '—';
}

function formatAddress(c: {
  addressLine1?: string | null;
  addressLine2?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  pinCode?: string | null;
}): string {
  const line1 = c.addressLine1?.trim();
  const line2 = c.addressLine2?.trim();
  const legacy = c.address?.trim();
  // Prefer structured lines; legacy `address` often duplicates them.
  const street = [line1, line2].filter(Boolean);
  const streetBits = street.length > 0 ? street : legacy ? [legacy] : [];
  const bits = [...streetBits, c.city, c.state, c.country, c.pinCode]
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean);
  return bits.length ? bits.join(', ') : '—';
}

function formatGst(c: { companyGst?: string | null; gstNumber?: string | null }): string {
  return (c.companyGst || c.gstNumber || '').trim() || '—';
}

function formatMap(c: { latitude?: number | null; longitude?: number | null }): string {
  if (c.latitude == null || c.longitude == null) return '—';
  if (!Number.isFinite(c.latitude) || !Number.isFinite(c.longitude)) return '—';
  return `${c.latitude.toFixed(6)}, ${c.longitude.toFixed(6)}`;
}

function contactPersonLabel(c: {
  contactPerson?: string | null;
  contacts?: unknown;
}): string {
  const legacy = c.contactPerson?.trim();
  if (legacy) return legacy;
  const named = parseContactsPayload(c.contacts)
    .map((entry) => formatContactPersonName(entry))
    .filter(Boolean);
  return named.join('; ') || '—';
}

function norm(q: string): string {
  return q.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** “customer details for Ramesh” / “show customer CUST…” → customer_detail_lookup */
export function matchCustomerDetailLookupIntent(
  question: string,
  role: UserRole,
): ZenithNlIntent | null {
  if (!metricAllowedForRole('customer_detail_lookup', role)) return null;
  const q = norm(question);
  if (!q || q.length < 5) return null;

  const named =
    q.match(
      /\b(?:customer\s+details?|details?\s+of\s+customer|show\s+customer|open\s+customer|customer\s+record)\s+(?:for\s+|of\s+)?([a-z][a-z0-9.\s'-]{1,40})$/,
    ) ||
    q.match(/\bwho\s+is\s+customer\s+([a-z][a-z0-9.\s'-]{1,40})$/) ||
    q.match(/\b(?:show|open|status\s+of)\s+customer\s+([a-z0-9][a-z0-9.\s'-]{1,40})$/) ||
    q.match(/^([a-z][a-z0-9.\s'-]{1,40})\s+customer\s+(?:details?|status|info|record)$/);

  const idOnly = q.match(/\bcustomer\s+(?:id|#)\s*([a-z0-9]{4,12})\b/);

  const raw = (named?.[1] || idOnly?.[1] || '').replace(/[.?!]+$/, '').trim();
  if (!raw || raw.length < 2) return null;
  if (
    /^(the|my|our|all|this|a|an|list|search|details?|record|for|of|project|projects)$/.test(raw)
  ) {
    return null;
  }

  return {
    metric: 'customer_detail_lookup',
    viz: 'table',
    filters: { search: raw },
    insightHints: `customer ${raw}`,
  };
}

/** Phrases that look like “in X” but are not city names (e.g. “in customer master”). */
function isNonCityPlacePhrase(raw: string): boolean {
  const t = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (
    /^(customer\s+master|the\s+customer\s+master|master|crm|the\s+crm|database|system|rayenna|customers?|accounts?|the\s+system)$/.test(
      t,
    )
  ) {
    return true;
  }
  return /\b(pipeline|progress|proposal|engine|hybrids?|on[-\s]?grids?|off[-\s]?grids?|system\s+types?|any\s+stage|active|open|lost)\b/.test(
    t,
  );
}

/** Projects list default: every stage except Lost. */
function parseAskedPipeline(q: string): 'NOT_LOST' | 'LOST' | undefined {
  if (/\bnot\s+lost\b/.test(q) || /\bexcept\s+lost\b/.test(q)) return 'NOT_LOST';
  if (/\b(active|open)\s+pipelines?\b/.test(q) || /\bin\s+(the\s+)?pipeline\b/.test(q)) {
    return 'NOT_LOST';
  }
  if (/\blost\b/.test(q) && (/\bcustomers?\b/.test(q) || /\bprojects?\b/.test(q) || /\bdeals?\b/.test(q))) {
    return 'LOST';
  }
  return undefined;
}

function projectStatusClause(
  raw?: string | null,
): Prisma.EnumProjectStatusFilter | ProjectStatus | undefined {
  const st = raw?.trim().toUpperCase();
  if (!st) return undefined;
  if (st === 'NOT_LOST' || st === 'OPEN_PIPELINE' || st === 'ACTIVE_PIPELINE') {
    return { not: ProjectStatus.LOST };
  }
  if ((Object.values(ProjectStatus) as string[]).includes(st)) return st as ProjectStatus;
  return undefined;
}

function parseCustomerListType(q: string): 'RESIDENTIAL' | 'APARTMENT' | 'COMMERCIAL' | undefined {
  if (/\bapartments?\b/.test(q) || /\bhousing\s+societ/.test(q)) return 'APARTMENT';
  if (/\bcommercial\b/.test(q) || /\bbusiness(?:es)?\b/.test(q)) return 'COMMERCIAL';
  if (/\bresidential\b/.test(q) || /\bresidents?\b/.test(q)) return 'RESIDENTIAL';
  return undefined;
}

/** Project.systemType named in a customer-list question. */
function parseAskedSystemType(q: string): SystemType | undefined {
  if (/\bhybrids?\b/.test(q)) return SystemType.HYBRID;
  if (/\boff[-\s]?grids?\b/.test(q)) return SystemType.OFF_GRID;
  if (/\bon[-\s]?grids?\b/.test(q)) return SystemType.ON_GRID;
  return undefined;
}

/** “customers by system type” with no On-grid / Off-grid / Hybrid named. */
function wantsCustomersGroupedBySystemType(q: string): boolean {
  return (
    /\bsystem\s+types?\b/.test(q) &&
    /\b(by|group(?:ed)?|breakdown|mix|split)\b/.test(q) &&
    !parseAskedSystemType(q)
  );
}

/** List customers by city / type / salesperson / Customer Master. */
export function matchCustomersListIntent(
  question: string,
  role: UserRole,
): ZenithNlIntent | null {
  if (!metricAllowedForRole('customers_list_slice', role)) return null;
  const q = norm(question);
  if (!/\b(list|show|all|which|find)\b/.test(q)) return null;
  // Avoid stealing project lists, PE/proposal lists, and customer detail.
  if (/\bprojects?\b/.test(q) && !/\bcustomers?\b/.test(q)) return null;
  if (mentionsProposalEngineAsk(q)) return null;
  if (/\b(customer\s+details?|customer\s+record|open\s+customer)\b/.test(q)) return null;

  const customerType = parseCustomerListType(q);
  const systemType = parseAskedSystemType(q);
  const groupBySystemType = wantsCustomersGroupedBySystemType(q);
  const mentionsCustomers = /\bcustomers?\b/.test(q);
  const mentionsCustomerMaster = /\bcustomer\s+master\b/.test(q);
  // “show all apartments” / “list commercial in customer master” need a customer-list signal.
  if (!customerType && !systemType && !groupBySystemType && !mentionsCustomers && !mentionsCustomerMaster) {
    return null;
  }

  const filters: ZenithNlIntent['filters'] = {};
  if (customerType) filters.customerType = customerType;
  if (systemType) filters.systemType = systemType;
  else if (groupBySystemType) filters.groupBy = 'systemType';
  const pipeline = parseAskedPipeline(q);
  if (pipeline) filters.projectStatus = pipeline;

  // Prefer “in Kochi” / “city Kochi”; ignore “in customer master” / “in active pipeline”.
  const cityMatch =
    q.match(/\bcity\s+([a-z][a-z\s-]{1,30})$/) ||
    q.match(/\b(?:in|from|at)\s+([a-z][a-z\s-]{1,40})$/);
  const cityRaw = cityMatch?.[1]?.trim();
  if (
    cityRaw &&
    !pipeline &&
    !isNonCityPlacePhrase(cityRaw) &&
    !/\b(hybrids?|on[-\s]?grids?|off[-\s]?grids?|system\s+types?)\b/.test(cityRaw)
  ) {
    filters.city = cityRaw;
  }

  const sales = q.match(
    /\b(?:for|by)\s+sales(?:person|man)?\s+([a-z][a-z.\s]{1,40}?)(?:\?|$)/i,
  );
  if (sales?.[1]) filters.salespersonName = sales[1].trim();

  const hints = systemType
    ? `${systemTypeLabel(systemType).toLowerCase()} system customers`
    : groupBySystemType
      ? 'customers by system type'
      : customerType === 'APARTMENT'
        ? 'apartment customers'
        : customerType === 'COMMERCIAL'
          ? 'commercial customers'
          : customerType === 'RESIDENTIAL'
            ? 'residential customers'
            : 'customers list';

  return {
    metric: 'customers_list_slice',
    viz: 'table',
    filters: Object.keys(filters).length ? filters : undefined,
    insightHints: hints,
  };
}

const customerDetailSelect = {
  id: true,
  customerId: true,
  customerName: true,
  prefix: true,
  firstName: true,
  middleName: true,
  lastName: true,
  customerType: true,
  phone: true,
  email: true,
  contactNumbers: true,
  contacts: true,
  contactPerson: true,
  city: true,
  state: true,
  country: true,
  address: true,
  addressLine1: true,
  addressLine2: true,
  pinCode: true,
  gstNumber: true,
  companyGst: true,
  consumerNumber: true,
  companyName: true,
  idProofType: true,
  idProofNumber: true,
  latitude: true,
  longitude: true,
  createdAt: true,
  salesperson: { select: { name: true } },
  projects: {
    select: {
      id: true,
      slNo: true,
      projectStatus: true,
      type: true,
      systemCapacity: true,
      projectCost: true,
      balanceAmount: true,
      paymentStatus: true,
    },
    orderBy: { updatedAt: 'desc' as const },
    take: 8,
  },
  _count: { select: { projects: true } },
} satisfies Prisma.CustomerSelect;

export async function execCustomerDetailLookup(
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
      insight: 'Ask for a customer by name or customer ID (e.g. “customer details for Ramesh”).',
      viz: emptyCustomerTable('Customer detail'),
    };
  }

  const nameOr: Prisma.CustomerWhereInput[] = [
    { customerId: { equals: raw, mode: 'insensitive' } },
    { customerName: { contains: raw, mode: 'insensitive' } },
    { firstName: { contains: raw, mode: 'insensitive' } },
    { lastName: { contains: raw, mode: 'insensitive' } },
    { phone: { contains: raw } },
    { contactNumbers: { contains: raw } },
    { email: { contains: raw, mode: 'insensitive' } },
  ];
  const where: Prisma.CustomerWhereInput = opts?.salespersonId
    ? { salespersonId: opts.salespersonId, OR: nameOr }
    : { OR: nameOr };

  const matches = await prisma.customer.findMany({
    where,
    select: customerDetailSelect,
    orderBy: { updatedAt: 'desc' },
    take: 5,
  });

  if (matches.length === 0) {
    const pool = await prisma.customer.findMany({
      where: opts?.salespersonId ? { salespersonId: opts.salespersonId } : {},
      select: customerDetailSelect,
      orderBy: { updatedAt: 'desc' },
      take: 800,
    });
    const ranked = rankNameMatches(raw, pool, (c) => displayName(c), {
      minScore: 0.62,
      limit: 5,
      getNames: (c) => [c.customerName, c.firstName, c.lastName, displayName(c)],
    });
    if (ranked.length > 0 && isConfidentNameMatch(ranked)) {
      matches.push(ranked[0]!.item);
    } else if (ranked.length > 0) {
      return {
        insight: `No exact match for “${raw}”. Did you mean one of these? Tap a row or ask “customer details for {name}”.`,
        viz: {
          kind: 'table',
          title: 'Similar names',
          columns: [
            { key: 'customerId', label: 'Customer ID' },
            { key: 'name', label: 'Name' },
            { key: 'city', label: 'City' },
            { key: 'score', label: 'Match' },
          ],
          rows: ranked.map((r) => ({
            customerId: r.item.customerId,
            name: r.name,
            city: r.item.city || '—',
            score: `${Math.round(r.score * 100)}%`,
            href: `/customers/${r.item.id}`,
          })),
        },
        projectsHref: `/customers?q=${encodeURIComponent(ranked[0]!.name)}`,
      };
    } else {
      return {
        insight: `No customer found for “${raw}”.`,
        viz: emptyCustomerTable('Customer detail'),
        projectsHref: `/customers?q=${encodeURIComponent(raw)}`,
        lookupMiss: { query: raw, suggestions: [] },
      };
    }
  }

  if (matches.length > 1) {
    return {
      insight: `Found ${matches.length} customers matching “${raw}”. Open one or refine the name.`,
      viz: {
        kind: 'table',
        title: 'Matching customers',
        columns: [
          { key: 'customerId', label: 'Customer ID' },
          { key: 'name', label: 'Name' },
          { key: 'city', label: 'City' },
          { key: 'phone', label: 'Phone' },
          { key: 'projects', label: 'Projects' },
        ],
        rows: matches.map((c) => ({
          customerId: c.customerId,
          name: displayName(c),
          city: c.city || '—',
          phone: formatCustomerPhones(c),
          projects: c._count.projects,
          href: `/customers/${c.id}`,
        })),
      },
      projectsHref: `/customers?q=${encodeURIComponent(raw)}`,
    };
  }

  const c = matches[0]!;
  const idProof =
    [c.idProofType, c.idProofNumber].map((p) => p?.trim()).filter(Boolean).join(' · ') || '—';

  const rows: { field: string; value: string; href?: string }[] = [
    { field: 'Customer ID', value: c.customerId },
    { field: 'Name', value: displayName(c) },
    { field: 'Type', value: getCustomerTypeChartLabel(c.customerType) },
    { field: 'Phone', value: formatCustomerPhones(c) },
    { field: 'Email', value: formatCustomerEmails(c) },
    { field: 'Contact person', value: contactPersonLabel(c) },
    { field: 'Company', value: c.companyName?.trim() || '—' },
    { field: 'GST', value: formatGst(c) },
    { field: 'Consumer no.', value: c.consumerNumber?.trim() || '—' },
    { field: 'City', value: c.city?.trim() || '—' },
    { field: 'Address', value: formatAddress(c) },
    { field: 'Map', value: formatMap(c) },
    { field: 'ID proof', value: idProof },
    { field: 'Salesperson', value: c.salesperson?.name || '—' },
    { field: 'Created', value: formatDate(c.createdAt) },
    { field: 'Projects', value: String(c._count.projects) },
  ];

  const linkedOrder = c.projects.reduce((s, p) => s + (Number(p.projectCost) || 0), 0);
  const linkedBalance = c.projects.reduce((s, p) => s + (Number(p.balanceAmount) || 0), 0);
  rows.push({
    field: 'Linked projects value',
    value: `${money(linkedOrder)} order · ${money(linkedBalance)} balance (latest ${c.projects.length} shown)`,
  });

  for (const p of c.projects) {
    const size =
      p.systemCapacity != null && Number.isFinite(p.systemCapacity)
        ? `${p.systemCapacity} kW`
        : null;
    const type = p.type?.replace(/_/g, ' ') || null;
    const bits = [
      p.projectStatus.replace(/_/g, ' '),
      type,
      size,
      money(p.projectCost),
      p.paymentStatus,
      `bal ${money(p.balanceAmount)}`,
    ].filter(Boolean);
    rows.push({
      field: `Project SL ${p.slNo}`,
      value: bits.join(' · '),
      href: `/projects/${p.id}`,
    });
  }

  return {
    insight: `${displayName(c)} (${c.customerId}) · ${getCustomerTypeChartLabel(c.customerType)} · ${c.city || 'no city'} · ${c._count.projects} project${c._count.projects === 1 ? '' : 's'} · ${money(linkedOrder)} linked order.`,
    viz: {
      kind: 'table',
      title: `Customer ${c.customerId}`,
      columns: [
        { key: 'field', label: 'Field' },
        { key: 'value', label: 'Value' },
      ],
      rows,
    },
    projectsHref: `/customers/${c.id}`,
  };
}

const SYSTEM_TYPES = [SystemType.ON_GRID, SystemType.OFF_GRID, SystemType.HYBRID] as const;

function askedSystemType(raw?: string | null): SystemType | undefined {
  const st = raw?.trim().toUpperCase();
  if (st === SystemType.ON_GRID || st === SystemType.OFF_GRID || st === SystemType.HYBRID) return st;
  return undefined;
}

async function execCustomersBySystemType(
  salespersonId?: string,
): Promise<{ viz: ZenithNlViz; insight: string; projectsHref?: string }> {
  const scope: Prisma.CustomerWhereInput = salespersonId ? { salespersonId } : {};
  const rows = await Promise.all(
    SYSTEM_TYPES.map(async (systemType) => {
      const [customers, projects] = await Promise.all([
        prisma.customer.count({
          where: { ...scope, projects: { some: { systemType } } },
        }),
        prisma.project.count({
          where: {
            systemType,
            ...(salespersonId ? { customer: { salespersonId } } : {}),
          },
        }),
      ]);
      return {
        system: systemTypeLabel(systemType),
        customers,
        projects,
        href: `/projects?systemType=${systemType}`,
      };
    }),
  );
  const [unset, unsetProjects] = await Promise.all([
    prisma.customer.count({
      where: {
        ...scope,
        NOT: { projects: { some: { systemType: { not: null } } } },
      },
    }),
    prisma.project.count({
      where: {
        systemType: null,
        ...(salespersonId ? { customer: { salespersonId } } : {}),
      },
    }),
  ]);
  rows.push({
    system: 'No system type',
    customers: unset,
    projects: unsetProjects,
    href: '/customers',
  });

  const named = rows
    .filter((r) => r.system !== 'No system type')
    .map((r) => `${r.system} ${r.customers}`)
    .join(' · ');

  return {
    insight: `Customers by system type · ${named}. ${unset} customer${unset === 1 ? '' : 's'} have no system type on a project. A customer with more than one type is counted in each. Click a row to open those projects.`,
    viz: {
      kind: 'table',
      title: 'Customers by system type',
      columns: [
        { key: 'system', label: 'System type' },
        { key: 'customers', label: 'Customers' },
        { key: 'projects', label: 'Projects' },
      ],
      rows,
    },
    projectsHref: '/projects',
  };
}

function customersListWhere(
  intent: ZenithNlIntent,
  opts?: { salespersonId?: string },
): Prisma.CustomerWhereInput {
  const where: Prisma.CustomerWhereInput = {};
  const city = intent.filters?.city?.trim();
  if (city) where.city = { contains: city, mode: 'insensitive' };
  const ct = intent.filters?.customerType?.trim().toUpperCase();
  if (ct === 'APARTMENT' || ct === 'COMMERCIAL') {
    where.customerType = ct;
  } else if (ct === 'RESIDENTIAL') {
    // Customer Master treats blank type as Residential.
    where.OR = [{ customerType: CustomerType.RESIDENTIAL }, { customerType: null }];
  }
  if (opts?.salespersonId) where.salespersonId = opts.salespersonId;
  return where;
}

function customersListTypeLabel(intent: ZenithNlIntent): string | null {
  const ct = intent.filters?.customerType?.trim().toUpperCase();
  if (ct === 'APARTMENT') return 'apartment';
  if (ct === 'COMMERCIAL') return 'commercial';
  if (ct === 'RESIDENTIAL') return 'residential';
  return null;
}

function customersListScopeBits(intent: ZenithNlIntent): string {
  const city = intent.filters?.city?.trim();
  const status = projectStatusClause(intent.filters?.projectStatus);
  const pipelineBit =
    status && typeof status === 'object' && 'not' in status && status.not === ProjectStatus.LOST
      ? 'in the active pipeline'
      : status === ProjectStatus.LOST
        ? 'that are lost'
        : typeof status === 'string'
          ? `in ${formatProjectStatusLifecycleLabel(status)}`
          : null;
  return [
    pipelineBit,
    city ? `in ${city}` : null,
    intent.filters?.salespersonName ? `for ${intent.filters.salespersonName}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** One row per matching project so click opens Projects, not Customer Master. */
async function execSystemTypeCustomerProjects(
  intent: ZenithNlIntent,
  systemType: SystemType,
  customerWhere: Prisma.CustomerWhereInput,
): Promise<{ viz: ZenithNlViz; insight: string; projectsHref?: string }> {
  const systemLabel = systemTypeLabel(systemType);
  const statusClause = projectStatusClause(intent.filters?.projectStatus);
  const projectWhere: Prisma.ProjectWhereInput = {
    systemType,
    ...(statusClause ? { projectStatus: statusClause } : {}),
    ...(Object.keys(customerWhere).length > 0 ? { customer: customerWhere } : {}),
  };
  const matchingProject = {
    systemType,
    ...(statusClause ? { projectStatus: statusClause } : {}),
  };
  const typeLabel = customersListTypeLabel(intent);
  const scopeBits = customersListScopeBits(intent);

  const [projects, totalProjects, totalCustomers] = await Promise.all([
    prisma.project.findMany({
      where: projectWhere,
      select: {
        id: true,
        slNo: true,
        projectStatus: true,
        customer: {
          select: {
            id: true,
            customerId: true,
            customerName: true,
            firstName: true,
            middleName: true,
            lastName: true,
            prefix: true,
            companyName: true,
            customerType: true,
            city: true,
            phone: true,
            contactNumbers: true,
            contacts: true,
            salesperson: { select: { name: true } },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
      take: TABLE_CAP,
    }),
    prisma.project.count({ where: projectWhere }),
    prisma.customer.count({
      where: { ...customerWhere, projects: { some: matchingProject } },
    }),
  ]);

  const noun = typeLabel
    ? `${typeLabel} customer${totalCustomers === 1 ? '' : 's'} with a ${systemLabel} system`
    : `customer${totalCustomers === 1 ? '' : 's'} with a ${systemLabel} system`;
  const projectBit =
    totalProjects !== totalCustomers ? ` · ${totalProjects} project${totalProjects === 1 ? '' : 's'}` : '';
  const shownBit =
    projects.length < totalProjects
      ? ` · showing ${projects.length} of ${totalProjects} projects (up to ${TABLE_CAP})`
      : ' · all shown';

  return {
    insight: projects.length
      ? `${totalCustomers} ${noun}${scopeBits ? ` ${scopeBits}` : ''}${projectBit}${shownBit}. Click a row to open the project.`
      : scopeBits
        ? `No ${systemLabel.toLowerCase()} customers ${scopeBits}.`
        : `No customers have a ${systemLabel} system on a project.`,
    viz: {
      kind: 'table',
      title:
        statusClause &&
        typeof statusClause === 'object' &&
        'not' in statusClause &&
        statusClause.not === ProjectStatus.LOST
          ? `${systemLabel} customers · active pipeline`
          : `${systemLabel} customers`,
      columns: [
        { key: 'name', label: 'Name' },
        { key: 'project', label: 'Project' },
        { key: 'status', label: 'Status' },
        { key: 'customerId', label: 'ID' },
        { key: 'type', label: 'Type' },
        { key: 'system', label: 'System' },
        { key: 'city', label: 'City' },
        { key: 'phone', label: 'Phone' },
        { key: 'sales', label: 'Salesperson' },
      ],
      rows: projects.map((p) => {
        const c = p.customer;
        return {
          customerId: c?.customerId || '—',
          project: `#${p.slNo}`,
          name: c ? displayName(c) : '—',
          type: getCustomerTypeChartLabel(c?.customerType ?? CustomerType.RESIDENTIAL),
          system: systemLabel,
          status: formatProjectStatusLifecycleLabel(p.projectStatus),
          city: c?.city || '—',
          phone: c ? formatCustomerPhones(c) : '—',
          sales: c?.salesperson?.name || '—',
          href: `/projects/${p.id}`,
          projectId: p.id,
          slNo: p.slNo,
        };
      }),
    },
    projectsHref: `/projects?systemType=${systemType}`,
  };
}

export async function execCustomersListSlice(
  intent: ZenithNlIntent,
  opts?: { salespersonId?: string },
): Promise<{ viz: ZenithNlViz; insight: string; projectsHref?: string }> {
  const systemType = askedSystemType(intent.filters?.systemType);
  if (intent.filters?.groupBy === 'systemType' && !systemType) {
    return execCustomersBySystemType(opts?.salespersonId);
  }

  const where = customersListWhere(intent, opts);
  const city = intent.filters?.city?.trim();
  const ct = intent.filters?.customerType?.trim().toUpperCase();
  if (systemType) {
    return execSystemTypeCustomerProjects(intent, systemType, where);
  }

  const customers = await prisma.customer.findMany({
    where,
    select: {
      id: true,
      customerId: true,
      customerName: true,
      firstName: true,
      middleName: true,
      lastName: true,
      prefix: true,
      companyName: true,
      customerType: true,
      city: true,
      phone: true,
      contactNumbers: true,
      contacts: true,
      salesperson: { select: { name: true } },
      _count: { select: { projects: true } },
    },
    orderBy: { updatedAt: 'desc' },
    take: TABLE_CAP,
  });

  const typeLabel = customersListTypeLabel(intent);
  const totalMatching = await prisma.customer.count({ where });
  const params = new URLSearchParams();
  // Customer Master list reads `type` from the URL.
  if (ct === 'RESIDENTIAL' || ct === 'APARTMENT' || ct === 'COMMERCIAL') {
    params.set('type', ct);
  }
  if (city) params.set('q', city);
  const qs = params.toString();
  const customersHref = qs ? `/customers?${qs}` : '/customers';
  const noun = typeLabel
    ? `${typeLabel} customer${totalMatching === 1 ? '' : 's'}`
    : `customer${totalMatching === 1 ? '' : 's'}`;
  const scopeBits = customersListScopeBits(intent);

  return {
    insight: customers.length
      ? `${totalMatching} ${noun}${scopeBits ? ` ${scopeBits}` : ''} in Customer Master${
          customers.length < totalMatching
            ? ` · showing ${customers.length} (up to ${TABLE_CAP})`
            : ` · all shown`
        }. Click a row to open the record.`
      : `No ${typeLabel ? `${typeLabel} customers` : 'customers'}${scopeBits ? ` ${scopeBits}` : ''} match in Customer Master.`,
    viz: {
      kind: 'table',
      title: typeLabel
        ? `${typeLabel.charAt(0).toUpperCase()}${typeLabel.slice(1)} customers`
        : 'Customers',
      columns: [
        { key: 'customerId', label: 'ID' },
        { key: 'name', label: 'Name' },
        { key: 'type', label: 'Type' },
        { key: 'city', label: 'City' },
        { key: 'phone', label: 'Phone' },
        { key: 'sales', label: 'Salesperson' },
        { key: 'projects', label: 'Projects' },
      ],
      rows: customers.map((c) => ({
        customerId: c.customerId,
        name: displayName(c),
        type: getCustomerTypeChartLabel(c.customerType ?? CustomerType.RESIDENTIAL),
        projects: c._count.projects,
        city: c.city || '—',
        phone: formatCustomerPhones(c),
        sales: c.salesperson?.name || '—',
        href: `/customers/${c.id}`,
      })),
    },
    projectsHref: customersHref,
  };
}

function emptyCustomerTable(title: string): ZenithNlViz {
  return {
    kind: 'table',
    title,
    columns: [
      { key: 'field', label: 'Field' },
      { key: 'value', label: 'Value' },
    ],
    rows: [],
  };
}
