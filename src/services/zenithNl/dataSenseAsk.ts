import { UserRole } from '@prisma/client';
import { loadDataSenseGaps } from '../../utils/dataSense';
import type { ZenithNlIntent, ZenithNlMetric, ZenithNlViz } from './catalog';
import { metricAllowedForRole } from './catalog';

const METRIC: ZenithNlMetric = 'data_sense_summary';

function norm(q: string): string {
  return q.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** “Data Sense summary” / “why do projects need review?” → data_sense_summary */
export function matchDataSenseSummaryIntent(
  question: string,
  role: UserRole,
): ZenithNlIntent | null {
  if (!metricAllowedForRole(METRIC, role)) return null;
  const q = norm(question);
  if (!q || q.length < 6) return null;

  // Keep bare “projects needing review” as nav action when exact chip; allow summary phrases here.
  const hit =
    /\bdata\s*sense\b/.test(q) ||
    /\bneeds?\s+review\s+summary\b/.test(q) ||
    /\bwhy\s+(do\s+)?projects?\s+need\s+review\b/.test(q) ||
    /\bdata\s+quality\s+(gaps?|summary|issues?)\b/.test(q) ||
    /\b(summarise|summarize|summary\s+of)\s+(projects?\s+)?needing\s+review\b/.test(q) ||
    /\bwhich\s+projects?\s+need\s+review\b/.test(q) ||
    /\bshow\s+(me\s+)?(projects?\s+)?needing\s+review\b/.test(q);

  if (!hit) return null;
  // Pure navigate label handled by askActions exact chip.
  if (/^projects?\s+needing\s+review$/.test(q)) return null;

  return {
    metric: METRIC,
    viz: 'table',
    insightHints: 'data sense summary',
  };
}

export async function execDataSenseSummary(opts?: {
  salespersonId?: string;
}): Promise<{
  viz: ZenithNlViz;
  insight: string;
  projectsHref?: string;
}> {
  const gaps = await loadDataSenseGaps(
    {},
    { salespersonId: opts?.salespersonId, take: 40 },
  );
  const critical = gaps.filter((g) => g.severity === 'critical').length;

  return {
    insight: gaps.length
      ? `Data Sense: ${gaps.length} project${gaps.length === 1 ? '' : 's'} need review (${critical} critical). Open Projects for the full Needs Review filter.`
      : 'Data Sense: no projects currently need review.',
    viz: {
      kind: 'table',
      title: 'Data Sense — needs review',
      columns: [
        { key: 'slNo', label: 'SL' },
        { key: 'customer', label: 'Customer' },
        { key: 'stage', label: 'Stage' },
        { key: 'issue', label: 'Primary issue' },
        { key: 'severity', label: 'Severity' },
      ],
      rows: gaps.map((g) => ({
        slNo: g.projectSerialNumber ?? '—',
        customer: g.customerName,
        stage: g.stageLabel,
        issue: g.primaryTitle,
        severity: g.severity === 'critical' ? 'Critical' : 'Warning',
        projectId: g.projectId,
        href: `/projects/${g.projectId}`,
      })),
    },
    projectsHref: '/projects?dataSenseNeedsReview=true',
  };
}
