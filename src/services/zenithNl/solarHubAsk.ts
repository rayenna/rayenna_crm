import { UserRole } from '@prisma/client';
import { listSolarHubUsers, type SolarHubPlantLinkFilter } from '../solarHubAdminService';
import type { ZenithNlIntent, ZenithNlMetric, ZenithNlViz } from './catalog';
import { metricAllowedForRole } from './catalog';
import { extractZenithEntityFilters } from './entityFilters';

const SOLAR_HUB_ASK_ROLES: UserRole[] = [
  UserRole.ADMIN,
  UserRole.OPERATIONS,
  UserRole.MANAGEMENT,
];

const METRIC: ZenithNlMetric = 'solar_hub_users_list';

function norm(q: string): string {
  return q.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Accept common typo “unliked” as “unlinked”. */
function mentionsUnlinked(q: string): boolean {
  return /\b(unlinked|unliked|not\s+linked|no\s+hub\s+link|without\s+(a\s+)?(hub|plant)\s+link|plant\s*=?\s*none)\b/.test(
    q,
  );
}

function mentionsLinked(q: string): boolean {
  return /\b(linked|with\s+(a\s+)?(hub|plant)\s+link|plant\s+linked)\b/.test(q) && !mentionsUnlinked(q);
}

function detectPlantCloud(q: string): SolarHubPlantLinkFilter | '' {
  if (mentionsUnlinked(q)) return 'none';
  // Cloud plant link (not merely inverter brand): “linked to Deye”, “Deye plant/station/cloud”
  if (
    /\bdeye\b/.test(q) &&
    /\b(plant|station|cloud|portal|linked|link)\b/.test(q) &&
    !/\binverters?\b/.test(q)
  ) {
    return 'deye';
  }
  if (
    /\bsolis\b/.test(q) &&
    /\b(plant|station|cloud|portal|linked|link|ids?)\b/.test(q) &&
    !/\binverters?\b/.test(q)
  ) {
    return 'solis';
  }
  if (
    /\bsunways\b/.test(q) &&
    /\b(plant|station|cloud|portal|linked|link|ids?)\b/.test(q) &&
    !/\binverters?\b/.test(q)
  ) {
    return 'sunways';
  }
  if (mentionsLinked(q) && /\bdeye\b/.test(q)) return 'deye';
  if (mentionsLinked(q) && /\bsolis\b/.test(q)) return 'solis';
  if (mentionsLinked(q) && /\bsunways\b/.test(q)) return 'sunways';
  return '';
}

function detectInverterBrand(q: string): string | undefined {
  // Prefer explicit “inverter(s)” wording so “linked to Deye cloud” stays plantLink, not brand.
  if (/\binverters?\b/.test(q)) {
    const fromEntity = extractZenithEntityFilters(q).inverterBrand;
    if (fromEntity) return fromEntity;
    if (/\bdeye\b/.test(q)) return 'Deye';
    if (/\bsolis\b/.test(q)) return 'Solis';
    if (/\bsunways\b/.test(q)) return 'Sunways';
  }
  return undefined;
}

function looksLikeSolarHubUsersAsk(q: string): boolean {
  if (/\b(solar\s*hub|hub\s+users?|hub\s+accounts?|consumer\s+app\s+users?)\b/.test(q)) return true;
  if (mentionsUnlinked(q) && /\b(hub|plant|solis|deye|sunways|station)\b/.test(q)) return true;
  if (
    /\b(never\s+logged\s+in|inactive\s+hub|active\s+hub\s+users?|hub\s+maintenance)\b/.test(q)
  ) {
    return true;
  }
  return false;
}

export function buildSolarHubUsersHref(filters: {
  plantLink?: SolarHubPlantLinkFilter | '';
  inverterBrand?: string;
  neverLoggedIn?: boolean;
  active?: 'active' | 'inactive' | 'all';
  search?: string;
}): string {
  const params = new URLSearchParams();
  if (filters.search?.trim()) params.set('q', filters.search.trim());
  if (filters.active === 'active') params.set('active', 'true');
  if (filters.active === 'inactive') params.set('active', 'false');
  if (filters.inverterBrand?.trim()) params.set('inverter', filters.inverterBrand.trim());
  if (filters.plantLink) params.set('plant', filters.plantLink);
  if (filters.neverLoggedIn) params.set('neverLoggedIn', 'true');
  const qs = params.toString();
  return qs ? `/solar-hub/users?${qs}` : '/solar-hub/users';
}

/**
 * “Show unlinked Solar Hub users with Deye inverters” → solar_hub_users_list
 * Prefer this over projects_ops_detail hub slices when the ask is about Solar Hub users/plants.
 */
export function matchSolarHubUsersIntent(
  question: string,
  role: UserRole,
): ZenithNlIntent | null {
  if (!SOLAR_HUB_ASK_ROLES.includes(role)) return null;
  if (!metricAllowedForRole(METRIC, role)) return null;
  const q = norm(question);
  if (!q || q.length < 5) return null;
  if (!looksLikeSolarHubUsersAsk(q)) return null;

  // Nav-only phrases (“go to solar hub”) should stay as ask actions, not list metrics.
  if (/^(go\s+to\s+|open\s+)?solar\s*hub$/.test(q)) return null;
  if (/solar\s*hub\s+(provision|maintenance)\b/.test(q)) return null;

  const plantLink = detectPlantCloud(q);
  const inverterBrand = detectInverterBrand(q);
  const neverLoggedIn = /\bnever\s+logged\s+in\b/.test(q);
  let active: 'active' | 'inactive' | 'all' = 'all';
  if (/\binactive\b/.test(q)) active = 'inactive';
  else if (/\bactive\b/.test(q) && !neverLoggedIn) active = 'active';

  // If ask is only “hub plant status” pie without list wording, leave to summary metric.
  if (
    !mentionsUnlinked(q) &&
    !mentionsLinked(q) &&
    !plantLink &&
    !inverterBrand &&
    !neverLoggedIn &&
    active === 'all' &&
    !/\b(users?|accounts?|list|show|find|which)\b/.test(q)
  ) {
    return null;
  }

  return {
    metric: METRIC,
    viz: 'table',
    filters: {
      ...(plantLink === 'none'
        ? { hubPlantLinked: false }
        : plantLink
          ? { hubPlantLinked: true, hubPlantCloud: plantLink }
          : {}),
      ...(inverterBrand ? { inverterBrand } : {}),
      ...(neverLoggedIn ? { neverLoggedIn: true } : {}),
      ...(active !== 'all' ? { solarHubActive: active } : {}),
    },
    insightHints: 'solar hub users',
  };
}

export async function execSolarHubUsersList(intent: ZenithNlIntent): Promise<{
  viz: ZenithNlViz;
  insight: string;
  projectsHref?: string;
}> {
  const plantLink: SolarHubPlantLinkFilter | undefined =
    intent.filters?.hubPlantCloud === 'solis' ||
    intent.filters?.hubPlantCloud === 'deye' ||
    intent.filters?.hubPlantCloud === 'sunways' ||
    intent.filters?.hubPlantCloud === 'none'
      ? intent.filters.hubPlantCloud
      : intent.filters?.hubPlantLinked === false
        ? 'none'
        : undefined;

  const inverterBrand = intent.filters?.inverterBrand?.trim() || undefined;
  const neverLoggedIn = intent.filters?.neverLoggedIn === true;
  const activeFilter =
    intent.filters?.solarHubActive === 'active'
      ? ('true' as const)
      : intent.filters?.solarHubActive === 'inactive'
        ? ('false' as const)
        : undefined;

  const { items, total } = await listSolarHubUsers({
    plantLink,
    inverterBrand,
    neverLoggedIn,
    active: activeFilter,
    page: 1,
    limit: 50,
  });

  const href = buildSolarHubUsersHref({
    plantLink: plantLink || '',
    inverterBrand,
    neverLoggedIn,
    active: intent.filters?.solarHubActive,
  });

  const bits: string[] = [];
  if (plantLink === 'none') bits.push('unlinked plants');
  else if (plantLink) bits.push(`${plantLink} plant linked`);
  if (inverterBrand) bits.push(`${inverterBrand} inverters`);
  if (neverLoggedIn) bits.push('never logged in');
  if (activeFilter === 'true') bits.push('active');
  if (activeFilter === 'false') bits.push('inactive');
  const label = bits.length ? bits.join(' · ') : 'all Solar Hub users';

  return {
    insight: total
      ? `Solar Hub: ${total} user${total === 1 ? '' : 's'} matching ${label} (showing up to ${items.length}).`
      : `No Solar Hub users match ${label}.`,
    viz: {
      kind: 'table',
      title: `Solar Hub users — ${label}`,
      columns: [
        { key: 'username', label: 'Username' },
        { key: 'customer', label: 'Customer' },
        { key: 'slNo', label: 'SL' },
        { key: 'status', label: 'Project' },
        { key: 'inverter', label: 'Inverter' },
        { key: 'plant', label: 'Plant link' },
        { key: 'active', label: 'Active' },
        { key: 'lastLogin', label: 'Last login' },
      ],
      rows: items.map((u) => {
        const plant =
          u.project.deyeStationId
            ? `Deye ${u.project.deyeStationId}`
            : u.project.solisStationId
              ? `Solis ${u.project.solisStationId}`
              : u.project.sunwaysStationId
                ? `Sunways ${u.project.sunwaysStationId}`
                : 'Unlinked';
        return {
          username: u.username,
          customer: u.project.customerName || '—',
          slNo: u.project.slNo ?? '—',
          status: u.project.projectStatus,
          inverter: u.project.inverterBrand || '—',
          plant,
          active: u.isActive ? 'Yes' : 'No',
          lastLogin: u.lastLoginAt ? u.lastLoginAt.slice(0, 10) : 'Never',
          href: `/solar-hub/users/${u.id}`,
        };
      }),
    },
    projectsHref: href,
  };
}
