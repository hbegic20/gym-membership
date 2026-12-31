import type { Database } from '@gym/db';
import {
  offlineCodeHash,
  type EntryMembership,
  type OfflineSnapshot,
  type OfflineSnapshotEntry,
} from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { RequestContext } from '../../context/request-context';
import { DATABASE } from '../../database/database.module';
import {
  CheckinsRepository,
  type ScanClock,
  type SnapshotCredential,
  type SnapshotMember,
  type SnapshotPack,
} from './checkins.repository';
import { CheckinService, type EntryEvaluation } from './checkins.service';

function groupBy<Item>(items: readonly Item[], keyOf: (item: Item) => string): Map<string, Item[]> {
  const groups = new Map<string, Item[]>();
  for (const item of items) {
    const group = groups.get(keyOf(item));
    if (group) {
      group.push(item);
    } else {
      groups.set(keyOf(item), [item]);
    }
  }
  return groups;
}

function byLatestStart(a: SnapshotPack, b: SnapshotPack): number {
  return b.startsOn.localeCompare(a.startsOn) || b.id.localeCompare(a.id);
}

function shownMembership(
  packs: readonly SnapshotPack[],
  { visit, moves }: EntryEvaluation,
  today: string,
): EntryMembership | null {
  const moved = packs.map((pack) => {
    const move = moves.find((candidate) => candidate.membershipId === pack.id);
    return move ? { ...pack, startsOn: move.startsOn, endsOn: move.endsOn } : pack;
  });
  const used = visit ? moved.find((pack) => pack.id === visit.membershipId) : undefined;
  const shown = used ?? moved.filter((pack) => pack.startsOn <= today).toSorted(byLatestStart)[0];
  return shown
    ? {
        planName: shown.planName,
        planType: shown.planType,
        endsOn: shown.endsOn,
        visitsLeft: used && visit ? visit.visitsLeftAfter : shown.visitsLeft,
      }
    : null;
}

@Injectable()
export class OfflineSnapshotService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CheckinsRepository) private readonly checkins: CheckinsRepository,
    @Inject(CheckinService) private readonly rules: CheckinService,
    @Inject(RequestContext) private readonly context: RequestContext,
  ) {}

  async snapshot(): Promise<OfflineSnapshot> {
    const { clock, rows } = await this.db.transaction(
      async (tx) => ({
        clock: await this.checkins.clock(tx),
        rows: await this.checkins.snapshotRows(tx),
      }),
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
    const gymId = this.context.orgId;
    const credentialsOf = groupBy(rows.credentials, (credential) => credential.memberId);
    const packsOf = groupBy(rows.packs, (pack) => pack.memberId);
    const entries = await Promise.all(
      rows.members.map((member) =>
        this.entryOf(
          gymId,
          member,
          credentialsOf.get(member.id) ?? [],
          packsOf.get(member.id) ?? [],
          clock,
        ),
      ),
    );
    return {
      gymId,
      generatedAt: clock.now.toISOString(),
      validOn: clock.today,
      entries: entries.toSorted((a, b) => a.memberNumber - b.memberNumber),
    };
  }

  private async entryOf(
    gymId: string,
    member: SnapshotMember,
    credentials: readonly SnapshotCredential[],
    packs: readonly SnapshotPack[],
    clock: ScanClock,
  ): Promise<OfflineSnapshotEntry> {
    const evaluation = this.rules.evaluate({
      at: clock.now,
      today: clock.today,
      graceDays: clock.graceDays,
      code: 'valid',
      nearestAdmittedAt: null,
      memberships: packs,
      override: false,
    });
    const qr = credentials.find((credential) => credential.qrHandle !== null);
    return {
      memberId: member.id,
      memberNumber: member.memberNumber,
      name: member.name,
      photoUrl: member.photoUrl,
      codeHashes: await Promise.all(
        credentials.flatMap((credential) =>
          credential.code
            ? [offlineCodeHash(gymId, { kind: 'static', code: credential.code })]
            : [],
        ),
      ),
      qrHandleHash: qr?.qrHandle
        ? await offlineCodeHash(gymId, { kind: 'qr', handle: qr.qrHandle })
        : null,
      decision: evaluation.decision,
      membership: shownMembership(packs, evaluation, clock.today),
    };
  }
}
