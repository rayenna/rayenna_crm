import { describe, expect, it } from 'vitest';
import { UserRole } from '@prisma/client';
import { matchExactChipIntent } from './chipIntents';
import { matchDataSenseSummaryIntent } from './dataSenseAsk';
import { matchAskActionIntent } from './askActions';

describe('matchDataSenseSummaryIntent', () => {
  it('maps Data Sense summary phrases', () => {
    expect(matchDataSenseSummaryIntent('Data Sense summary', UserRole.ADMIN)?.metric).toBe(
      'data_sense_summary',
    );
    expect(
      matchDataSenseSummaryIntent('which projects need review', UserRole.MANAGEMENT)?.metric,
    ).toBe('data_sense_summary');
  });

  it('leaves Projects Needing Review as navigate action', () => {
    expect(matchDataSenseSummaryIntent('Projects Needing Review', UserRole.ADMIN)).toBeNull();
    expect(matchAskActionIntent('Projects Needing Review', UserRole.ADMIN)?.href).toBe(
      '/projects?dataSenseNeedsReview=true',
    );
  });

  it('is available via chip matcher', () => {
    expect(matchExactChipIntent('Data Sense summary', UserRole.ADMIN)?.metric).toBe(
      'data_sense_summary',
    );
  });
});
