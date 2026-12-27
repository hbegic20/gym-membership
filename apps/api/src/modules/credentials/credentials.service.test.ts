import { createSecretKey } from 'node:crypto';
import type { Database, Transaction } from '@gym/db';
import { base32Decode, totpAt, totpStep, verifyTotp, type Credential } from '@gym/shared';
import { describe, expect, it, vi } from 'vitest';
import type { AuditEntity, AuditEntry, AuditLog } from '../../audit/audit-log';
import type { RequestContext } from '../../context/request-context';
import { QrSecretCipher } from '../../crypto/qr-secret-cipher';
import type { CredentialsRepository, NewQr, StoredQr } from './credentials.repository';
import { CredentialsService } from './credentials.service';

const tx = {} as Transaction;
const GYM_ID = '019b1a2c-3d4e-7f00-8a00-00000000000a';
const MEMBER_ID = '019b1a2c-3d4e-7f00-8a00-000000000001';
const CREDENTIAL_ID = '019b1a2c-3d4e-7f00-8a00-000000000002';
const BLOCKED_AT = '2026-12-26T10:00:00.000Z';
const NOW = '2026-12-26T12:00:00.000Z';

const card: Credential = {
  id: CREDENTIAL_ID,
  memberId: MEMBER_ID,
  type: 'card',
  code: 'CARD-001',
  blockedAt: null,
  blockReason: null,
  createdAt: '2026-12-20T10:00:00.000Z',
};

const qrOf = (values: NewQr): Credential => ({
  id: values.id,
  memberId: values.memberId,
  type: 'qr',
  code: null,
  blockedAt: null,
  blockReason: null,
  createdAt: NOW,
});

function setup({
  member = true,
  stored = null as Credential | null,
  active = null as Credential | null,
  activeQr = null as StoredQr | null,
  hadQr = false,
} = {}) {
  const inserted: NewQr[] = [];
  const repository = {
    memberExists: vi.fn(async () => member),
    memberForUpdate: vi.fn(async () => (member ? MEMBER_ID : null)),
    memberOfSignedInUserForUpdate: vi.fn(async () => (member ? MEMBER_ID : null)),
    list: vi.fn(async () => [card]),
    findForUpdate: vi.fn(async () => stored),
    memberIdOf: vi.fn(async () => stored?.memberId ?? null),
    activeOfType: vi.fn(async () => active),
    activeQr: vi.fn(async () => activeQr),
    hasAnyQr: vi.fn(async () => hadQr || activeQr !== null),
    insertStatic: vi.fn(async () => card),
    insertQr: vi.fn(async (_tx: Transaction, values: NewQr): Promise<Credential | null> => {
      inserted.push(values);
      return qrOf(values);
    }),
    block: vi.fn(
      async (_tx: Transaction, id: string, reason: string): Promise<Credential | null> => ({
        ...(stored ?? active ?? card),
        id,
        blockedAt: BLOCKED_AT,
        blockReason: reason,
      }),
    ),
    now: vi.fn(async () => NOW),
  };
  const audit = {
    record: vi.fn(async (_tx: Transaction, _entry: AuditEntry<AuditEntity>) => undefined),
  };
  const db = { transaction: vi.fn(async (work: (tx: Transaction) => unknown) => work(tx)) };
  const cipher = new QrSecretCipher(createSecretKey(Buffer.alloc(32, 7)));
  const context = { orgId: GYM_ID } as RequestContext;
  const service = new CredentialsService(
    db as unknown as Database,
    repository as unknown as CredentialsRepository,
    audit as unknown as AuditLog,
    cipher,
    context,
  );
  return { service, repository, audit, cipher, inserted };
}

describe('CredentialsService', () => {
  describe('cards and tags', () => {
    it('issues a card under the member lock and audits it', async () => {
      const { service, repository, audit } = setup();

      await expect(service.issue(MEMBER_ID, { type: 'card', code: 'CARD-001' })).resolves.toEqual(
        card,
      );

      expect(repository.memberForUpdate).toHaveBeenCalledWith(tx, MEMBER_ID);
      expect(repository.insertStatic).toHaveBeenCalledWith(tx, MEMBER_ID, {
        type: 'card',
        code: 'CARD-001',
      });
      expect(audit.record).toHaveBeenCalledWith(tx, {
        action: 'create',
        entity: 'credential',
        entityId: CREDENTIAL_ID,
        before: null,
        after: card,
      });
    });

    it('refuses a second active card: the old one has to be blocked first', async () => {
      const { service, repository, audit } = setup({ active: card });

      await expect(
        service.issue(MEMBER_ID, { type: 'card', code: 'CARD-002' }),
      ).rejects.toMatchObject({ code: 'CREDENTIAL_TYPE_ACTIVE', status: 409 });
      expect(repository.activeOfType).toHaveBeenCalledWith(tx, MEMBER_ID, 'card');
      expect(repository.insertStatic).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it.each([
      ['listing', (service: CredentialsService) => service.list(MEMBER_ID)],
      [
        'issuing',
        (service: CredentialsService) => service.issue(MEMBER_ID, { type: 'tag', code: 'TAG-1' }),
      ],
      [
        'reissuing a QR',
        (service: CredentialsService) => service.reissueQr(MEMBER_ID, { reason: 'Lost phone' }),
      ],
    ])(
      'answers MEMBER_NOT_FOUND when %s for a member missing or in another gym',
      async (_name, call) => {
        const { service, audit } = setup({ member: false });

        await expect(call(service)).rejects.toMatchObject({
          code: 'MEMBER_NOT_FOUND',
          status: 404,
        });
        expect(audit.record).not.toHaveBeenCalled();
      },
    );
  });

  describe('blocking', () => {
    it('blocks an active credential with the reason and audits it', async () => {
      const { service, repository, audit } = setup({ stored: card });

      const blocked = await service.block(CREDENTIAL_ID, { reason: 'Lost card' });

      expect(repository.memberForUpdate).toHaveBeenCalledWith(tx, MEMBER_ID);
      expect(repository.memberForUpdate.mock.invocationCallOrder[0]).toBeLessThan(
        repository.findForUpdate.mock.invocationCallOrder[0] ?? 0,
      );
      expect(blocked).toMatchObject({ blockedAt: BLOCKED_AT, blockReason: 'Lost card' });
      expect(repository.block).toHaveBeenCalledWith(tx, CREDENTIAL_ID, 'Lost card');
      expect(audit.record).toHaveBeenCalledWith(tx, {
        action: 'block',
        entity: 'credential',
        entityId: CREDENTIAL_ID,
        before: card,
        after: blocked,
      });
    });

    it('returns a blocked credential unchanged, keeping its first reason', async () => {
      const blocked = { ...card, blockedAt: BLOCKED_AT, blockReason: 'Lost card' };
      const { service, repository, audit } = setup({ stored: blocked });

      await expect(service.block(CREDENTIAL_ID, { reason: 'Stolen' })).resolves.toEqual(blocked);
      expect(repository.block).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('answers CREDENTIAL_NOT_FOUND for a credential missing or in another gym', async () => {
      const { service } = setup();

      await expect(service.block(CREDENTIAL_ID, { reason: 'Lost card' })).rejects.toMatchObject({
        code: 'CREDENTIAL_NOT_FOUND',
        status: 404,
      });
    });
  });

  describe('QR codes', () => {
    const activeQr: StoredQr = {
      credential: { ...card, type: 'qr', code: null },
      handle: '00000000042',
      qrSecret: '',
    };

    it('reissues: blocks the active QR with the reason, then creates a new one', async () => {
      const { service, repository, audit, inserted } = setup({ activeQr });

      const created = await service.reissueQr(MEMBER_ID, { reason: 'Lost phone' });

      expect(repository.block).toHaveBeenCalledWith(tx, CREDENTIAL_ID, 'Lost phone');
      expect(inserted).toHaveLength(1);
      expect(created.id).toBe(inserted[0]?.id);
      expect(created.id).not.toBe(CREDENTIAL_ID);
      expect(audit.record.mock.calls.map(([, entry]) => [entry.action, entry.entityId])).toEqual([
        ['block', CREDENTIAL_ID],
        ['create', created.id],
      ]);
    });

    it('does not block or audit a QR that a parallel request blocked first', async () => {
      const { service, repository, audit } = setup({ activeQr });
      repository.block.mockResolvedValue(null);

      await service.reissueQr(MEMBER_ID, { reason: 'Lost phone' });

      expect(audit.record.mock.calls.map(([, entry]) => entry.action)).toEqual(['create']);
    });

    it('reissuing a member with no QR only creates one', async () => {
      const { service, repository, audit } = setup();

      await service.reissueQr(MEMBER_ID, { reason: 'Lost phone' });

      expect(repository.block).not.toHaveBeenCalled();
      expect(audit.record.mock.calls.map(([, entry]) => entry.action)).toEqual(['create']);
    });

    it('creates a QR whose secret is encrypted, bound to the gym and credential, and never audited', async () => {
      const { service, cipher, inserted, audit } = setup();

      await service.reissueQr(MEMBER_ID, { reason: 'Lost phone' });

      const [qr] = inserted;
      expect(qr?.handle).toMatch(/^\d{11}$/);
      expect(qr?.qrSecret).toMatch(/^v1\./);
      const secret = cipher.decrypt(qr?.qrSecret ?? '', {
        orgId: GYM_ID,
        credentialId: qr?.id ?? '',
      });
      expect(secret).toHaveLength(20);
      expect(JSON.stringify(audit.record.mock.calls)).not.toContain(qr?.qrSecret);
      expect(JSON.stringify(audit.record.mock.calls)).not.toContain(qr?.handle);
    });

    it('tries a new handle when one is already taken in the gym', async () => {
      const { service, repository, inserted } = setup();
      repository.insertQr.mockImplementationOnce(async (_tx, values) => {
        inserted.push(values);
        return null;
      });

      await service.reissueQr(MEMBER_ID, { reason: 'Lost phone' });

      expect(inserted).toHaveLength(2);
      expect(inserted[0]?.id).not.toBe(inserted[1]?.id);
    });

    it('gives up after three taken handles', async () => {
      const { service, repository } = setup();
      repository.insertQr.mockResolvedValue(null);

      await expect(service.reissueQr(MEMBER_ID, { reason: 'Lost phone' })).rejects.toThrow(
        'free QR handle',
      );
      expect(repository.insertQr).toHaveBeenCalledTimes(3);
    });
  });

  describe('my QR secret', () => {
    it('creates my first QR and returns a secret the app can compute valid codes from', async () => {
      const { service, repository, audit, inserted } = setup();

      const mine = await service.qrSecretForMe();

      expect(repository.memberOfSignedInUserForUpdate).toHaveBeenCalledWith(tx);
      expect(mine).toMatchObject({
        handle: inserted[0]?.handle,
        digits: 8,
        period: 30,
        serverTime: NOW,
      });
      expect(audit.record.mock.calls.map(([, entry]) => entry.action)).toEqual(['create']);
      const at = Date.parse(NOW);
      const code = await totpAt(base32Decode(mine.secret), totpStep(at));
      const stored = inserted[0];
      repository.activeQr.mockResolvedValue({
        credential: qrOf(stored as NewQr),
        handle: stored?.handle ?? '',
        qrSecret: stored?.qrSecret ?? '',
      });
      const again = await service.qrSecretForMe();
      expect(again.secret).toBe(mine.secret);
      expect((await verifyTotp(base32Decode(again.secret), code, at)).valid).toBe(true);
    });

    it('returns my existing QR without creating or auditing anything', async () => {
      const first = setup();
      await first.service.reissueQr(MEMBER_ID, { reason: 'Lost phone' });
      const stored = first.inserted[0] as NewQr;
      const { service, repository, audit } = setup({
        activeQr: { credential: qrOf(stored), handle: stored.handle, qrSecret: stored.qrSecret },
      });

      const mine = await service.qrSecretForMe();

      expect(mine.handle).toBe(stored.handle);
      expect(repository.insertQr).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('does not replace a QR that staff blocked: only a reissue brings it back', async () => {
      const { service, repository, audit } = setup({ hadQr: true });

      await expect(service.qrSecretForMe()).rejects.toMatchObject({
        code: 'QR_NOT_ISSUED',
        status: 409,
      });
      expect(repository.insertQr).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('answers MEMBER_NOT_FOUND when the signed-in user has no member record', async () => {
      const { service } = setup({ member: false });

      await expect(service.qrSecretForMe()).rejects.toMatchObject({
        code: 'MEMBER_NOT_FOUND',
        status: 404,
      });
    });
  });
});
