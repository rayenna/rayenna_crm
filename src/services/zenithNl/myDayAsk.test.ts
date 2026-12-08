import { describe, expect, it } from 'vitest';
import { UserRole } from '@prisma/client';
import { matchExactChipIntent } from './chipIntents';
import { matchMyDaySummaryIntent } from './myDayAsk';
import { matchAskActionIntent } from './askActions';

describe('matchMyDaySummaryIntent', () => {
  it('maps whats on my day', () => {
    expect(matchMyDaySummaryIntent("What's on my day?", UserRole.SALES)?.metric).toBe(
      'my_day_summary',
    );
    expect(matchMyDaySummaryIntent('my day tasks', UserRole.ADMIN)?.metric).toBe('my_day_summary');
  });

  it('does not steal bare Open My Day navigate', () => {
    expect(matchMyDaySummaryIntent('Open My Day', UserRole.ADMIN)).toBeNull();
    expect(matchAskActionIntent('Open My Day', UserRole.ADMIN)?.action).toBe('open_my_day');
  });

  it('is available via chip matcher', () => {
    expect(matchExactChipIntent("What's on my day?", UserRole.FINANCE)?.metric).toBe(
      'my_day_summary',
    );
  });
});
