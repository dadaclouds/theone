import type { MedplumClient } from '@medplum/core';
import type { ResourceType } from '@medplum/fhirtypes';

/**
 * Picks a human-readable reference number that is not already used by `resourceType` with the
 * given identifier system. Random (not time-based) candidates are checked against the server,
 * so numbers do not repeat across years of use.
 */
export async function uniqueNumber(
  medplum: MedplumClient,
  resourceType: ResourceType,
  system: string,
  format: (n: number) => string,
  random: () => number = Math.random,
  attempts = 10
): Promise<string> {
  for (let i = 0; i < attempts; i++) {
    const candidate = format(Math.floor(random() * 100_000));
    const clash = await medplum.searchOne(resourceType, { identifier: `${system}|${candidate}` }, { cache: 'no-cache' });
    if (!clash) return candidate;
  }
  throw new Error('Could not allocate a unique reference number; try again');
}
