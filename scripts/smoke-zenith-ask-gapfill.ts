/**
 * Smoke Ask Zenith gap-fill phrases (nav + My Day + Data Sense + PE/Solar Hub).
 *   npx tsx scripts/smoke-zenith-ask-gapfill.ts
 */
import path from 'path';
import dotenv from 'dotenv';

dotenv.config({ path: path.join(__dirname, '..', '.env') });

import jwt from 'jsonwebtoken';
import { UserRole } from '@prisma/client';
import prisma from '../src/prisma';

const API = process.env.SMOKE_API_BASE || 'http://localhost:3000';

async function main() {
  const admin = await prisma.user.findFirst({
    where: { role: UserRole.ADMIN },
    select: { id: true, email: true, role: true, tokenVersion: true },
  });
  if (!admin) throw new Error('no admin');

  const token = jwt.sign(
    { userId: admin.id, email: admin.email, role: admin.role, tokenVersion: admin.tokenVersion },
    process.env.JWT_SECRET!,
    { expiresIn: '15m' },
  );

  const ask = async (question: string) => {
    const res = await fetch(`${API}/api/dashboard/zenith-nl-query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, fy: [], quarter: [], month: [] }),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, any>;
    return {
      status: res.status,
      ok: json.ok,
      kind: json.kind,
      action: json.action,
      href: json.href,
      metric: json.intent?.metric,
      filters: json.intent?.filters,
      projectsHref: json.projectsHref,
      insight:
        typeof json.insight === 'string'
          ? json.insight.slice(0, 110)
          : typeof json.message === 'string'
            ? json.message.slice(0, 110)
            : undefined,
      rows: json.viz?.rows?.length,
    };
  };

  const cases: { q: string; label: string; expect: (r: Awaited<ReturnType<typeof ask>>) => boolean }[] =
    [
      {
        q: 'Open Chart Builder',
        label: 'chart builder nav',
        expect: (r) => r.kind === 'action' && r.href === '/reports/chart-builder',
      },
      {
        q: 'Solar Hub Help',
        label: 'solar hub help',
        expect: (r) => r.kind === 'action' && r.href === '/solar-hub/help',
      },
      {
        q: 'Open Proposal Engine',
        label: 'PE home',
        expect: (r) => r.kind === 'action' && r.href === 'pe-home',
      },
      {
        q: 'Open About',
        label: 'about',
        expect: (r) => r.kind === 'action' && r.href === '/about',
      },
      {
        q: 'Open Tally Export',
        label: 'tally',
        expect: (r) => r.kind === 'action' && r.href === '/tally-export',
      },
      {
        q: 'Go to Audit & Security',
        label: 'audit',
        expect: (r) => r.kind === 'action' && r.href === '/audit-security',
      },
      {
        q: 'Solar Hub Provisioning',
        label: 'provisioning',
        expect: (r) => r.kind === 'action' && r.href === '/solar-hub/provisioning',
      },
      {
        q: 'Solar Hub Maintenance',
        label: 'maintenance',
        expect: (r) => r.kind === 'action' && r.href === '/solar-hub/maintenance',
      },
      {
        q: "What's on my day?",
        label: 'my day summary',
        expect: (r) =>
          r.metric === 'my_day_summary' && String(r.projectsHref || '').includes('myday='),
      },
      {
        q: 'Data Sense summary',
        label: 'data sense',
        expect: (r) =>
          r.metric === 'data_sense_summary' &&
          String(r.projectsHref || '').includes('dataSenseNeedsReview'),
      },
      {
        q: 'open Ahmed Unni proposal',
        label: 'open proposal fuzzy',
        expect: (r) => r.metric === 'proposal_open_lookup',
      },
      {
        q: 'Show me the Unliked Solar Hub users having Deye inverters',
        label: 'hub unlinked deye',
        expect: (r) =>
          r.metric === 'solar_hub_users_list' && r.filters?.hubPlantLinked === false,
      },
    ];

  let pass = 0;
  for (const c of cases) {
    const r = await ask(c.q);
    const ok = r.status === 200 && r.ok !== false && c.expect(r);
    console.log(`${ok ? 'PASS' : 'FAIL'} ${c.label}`);
    console.log(
      '  ',
      JSON.stringify({
        kind: r.kind,
        action: r.action,
        href: r.href,
        metric: r.metric,
        filters: r.filters,
        projectsHref: r.projectsHref,
        rows: r.rows,
        insight: r.insight,
      }),
    );
    if (ok) pass += 1;
    await new Promise((r) => setTimeout(r, 250));
  }

  console.log(`\n${pass}/${cases.length} passed`);
  await prisma.$disconnect();
  if (pass !== cases.length) process.exit(1);
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
