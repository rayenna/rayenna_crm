import { UserRole } from '@prisma/client';
import prisma from '../../prisma';
import type { ZenithNlIntent, ZenithNlMetric, ZenithNlViz } from './catalog';
import { metricAllowedForRole } from './catalog';

const METRIC: ZenithNlMetric = 'my_day_summary';

function norm(q: string): string {
  return q.trim().toLowerCase().replace(/\s+/g, ' ');
}

function toDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

type TaskRow = {
  id: string;
  content: string;
  is_done: boolean;
  due_date: Date | null;
  project_id: string | null;
  project_label: string | null;
  sort_order: number;
};

/** “What's on my day?” / “my day tasks” → my_day_summary */
export function matchMyDaySummaryIntent(
  question: string,
  role: UserRole,
): ZenithNlIntent | null {
  if (!metricAllowedForRole(METRIC, role)) return null;
  const q = norm(question);
  if (!q || q.length < 5) return null;
  if (/^(open\s+)?my\s+day$/.test(q) || /^open\s+my\s+day\s+journal$/.test(q)) {
    // Nav-only phrases stay as askActions.
    return null;
  }
  const hit =
    /\bwhat'?s\s+on\s+my\s+day\b/.test(q) ||
    /\bmy\s+day\s+tasks?\b/.test(q) ||
    /\btasks?\s+on\s+my\s+day\b/.test(q) ||
    /\bshow\s+(me\s+)?my\s+day\b/.test(q) ||
    /\blist\s+my\s+day\b/.test(q) ||
    /\bmy\s+day\s+(summary|list|overview)\b/.test(q);
  if (!hit) return null;
  return {
    metric: METRIC,
    viz: 'table',
    insightHints: 'my day tasks',
  };
}

export async function execMyDaySummary(userId: string): Promise<{
  viz: ZenithNlViz;
  insight: string;
  projectsHref?: string;
}> {
  const todayStr = toDateStr(new Date());
  const rows = await prisma.$queryRaw<TaskRow[]>`
    SELECT id, content, is_done, due_date, project_id, project_label, sort_order
    FROM user_tasks
    WHERE user_id = ${userId}
      AND is_reminder = false
      AND (
        due_date IS NULL
        OR due_date >= ${todayStr}::date
        OR is_done = false
      )
    ORDER BY sort_order ASC, created_at DESC
    LIMIT 40
  `;

  const open = rows.filter((t) => !t.is_done);
  const done = rows.filter((t) => t.is_done);

  return {
    insight: rows.length
      ? `My Day: ${open.length} open task${open.length === 1 ? '' : 's'}${
          done.length ? `, ${done.length} done still in view` : ''
        }. Tap a row with a project to open it, or open My Day to manage tasks.`
      : 'My Day is clear — no open tasks right now. Open My Day to add one.',
    viz: {
      kind: 'table',
      title: 'My Day tasks',
      columns: [
        { key: 'task', label: 'Task' },
        { key: 'due', label: 'Due' },
        { key: 'status', label: 'Status' },
        { key: 'project', label: 'Project' },
      ],
      rows: rows.map((t) => ({
        task: t.content,
        due: t.due_date ? toDateStr(new Date(t.due_date)) : '—',
        status: t.is_done ? 'Done' : 'Open',
        project: t.project_label || '—',
        projectId: t.project_id || undefined,
        href: t.project_id ? `/projects/${t.project_id}` : undefined,
      })),
    },
    projectsHref: '/zenith?myday=1',
  };
}
