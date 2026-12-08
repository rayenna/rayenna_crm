import { describe, expect, it } from 'vitest';
import { UserRole } from '@prisma/client';
import { matchExactChipIntent } from './chipIntents';
import {
  buildSolarHubUsersHref,
  matchSolarHubUsersIntent,
} from './solarHubAsk';
import { matchProjectsOpsDetailIntent } from './projectDetailAsk';

describe('matchSolarHubUsersIntent', () => {
  it('maps unliked/unlinked Solar Hub + Deye inverters to unlinked + brand', () => {
    const intent = matchSolarHubUsersIntent(
      'Show me the Unliked Solar Hub users having Deye inverters',
      UserRole.ADMIN,
    );
    expect(intent?.metric).toBe('solar_hub_users_list');
    expect(intent?.filters?.hubPlantLinked).toBe(false);
    expect(intent?.filters?.inverterBrand).toMatch(/deye/i);
  });

  it('maps never logged in hub users', () => {
    const intent = matchSolarHubUsersIntent(
      'Never logged in Solar Hub users',
      UserRole.OPERATIONS,
    );
    expect(intent?.metric).toBe('solar_hub_users_list');
    expect(intent?.filters?.neverLoggedIn).toBe(true);
  });

  it('is available via chip matcher', () => {
    const intent = matchExactChipIntent(
      'Show me the Unliked Solar Hub users having Deye inverters',
      UserRole.ADMIN,
    );
    expect(intent?.metric).toBe('solar_hub_users_list');
    expect(intent?.filters?.hubPlantLinked).toBe(false);
  });

  it('builds Solar Hub deep links', () => {
    expect(
      buildSolarHubUsersHref({ plantLink: 'none', inverterBrand: 'Deye' }),
    ).toBe('/solar-hub/users?inverter=Deye&plant=none');
  });
});

describe('hub ops detail polarity', () => {
  it('maps unliked+Deye to hub_unlinked (not linked station ids)', () => {
    expect(
      matchProjectsOpsDetailIntent(
        'show me the unliked solar hub users having deye inverters',
        UserRole.ADMIN,
      )?.filters?.detailSlice,
    ).toBe('hub_unlinked');
  });

  it('still maps Show Solis IDs to hub station ids', () => {
    expect(
      matchProjectsOpsDetailIntent('Show Solis IDs', UserRole.ADMIN)?.filters?.detailSlice,
    ).toBe('hub_station_ids');
  });
});
