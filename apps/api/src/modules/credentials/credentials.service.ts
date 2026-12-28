import { randomBytes, randomInt } from 'node:crypto';
import { newId, type Database, type Transaction } from '@gym/db';
import {
  base32Encode,
  QR_DIGITS,
  QR_HANDLE_LENGTH,
  QR_STEP_SECONDS,
  type BlockCredentialInput,
  type Credential,
  type CredentialList,
  type IssueCredentialInput,
  type MemberQrSecret,
} from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { AuditLog } from '../../audit/audit-log';
import { RequestContext } from '../../context/request-context';
import { QrSecretCipher } from '../../crypto/qr-secret-cipher';
import { DATABASE } from '../../database/database.module';
import { AppError } from '../../errors/app-error';
import { CredentialsRepository, type StoredQr } from './credentials.repository';

const QR_SECRET_BYTES = 20;
const QR_HANDLE_ATTEMPTS = 3;
const QR_HANDLE_RANGE = 10 ** QR_HANDLE_LENGTH;

function memberNotFound(): AppError {
  return new AppError('MEMBER_NOT_FOUND', 404, 'This member does not exist.');
}

function newQrHandle(): string {
  return randomInt(0, QR_HANDLE_RANGE).toString().padStart(QR_HANDLE_LENGTH, '0');
}

@Injectable()
export class CredentialsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(CredentialsRepository) private readonly credentials: CredentialsRepository,
    @Inject(AuditLog) private readonly audit: AuditLog,
    @Inject(QrSecretCipher) private readonly cipher: QrSecretCipher,
    @Inject(RequestContext) private readonly context: RequestContext,
  ) {}

  async list(memberId: string): Promise<CredentialList> {
    if (!(await this.credentials.memberExists(memberId))) {
      throw memberNotFound();
    }
    return { items: await this.credentials.list(memberId) };
  }

  async issue(memberId: string, input: IssueCredentialInput): Promise<Credential> {
    return this.db.transaction(async (tx) => {
      await this.lockMember(tx, memberId);
      if (await this.credentials.activeOfType(tx, memberId, input.type)) {
        throw new AppError(
          'CREDENTIAL_TYPE_ACTIVE',
          409,
          'Block the active credential of this type first.',
        );
      }
      const credential = await this.credentials.insertStatic(tx, memberId, input);
      await this.auditCreated(tx, credential);
      return credential;
    });
  }

  async block(id: string, input: BlockCredentialInput): Promise<Credential> {
    return this.db.transaction(async (tx) => {
      const memberId = await this.credentials.memberIdOf(tx, id);
      if (memberId) {
        await this.lockMember(tx, memberId);
      }
      const credential = memberId ? await this.credentials.findForUpdate(tx, id) : null;
      if (!credential) {
        throw new AppError('CREDENTIAL_NOT_FOUND', 404, 'This credential does not exist.');
      }
      if (credential.blockedAt) {
        return credential;
      }
      const blocked = await this.blockLocked(tx, credential, input.reason);
      if (!blocked) {
        throw new Error('Blocking a locked, active credential changed no row.');
      }
      return blocked;
    });
  }

  async reissueQr(memberId: string, input: BlockCredentialInput): Promise<Credential> {
    return this.db.transaction(async (tx) => {
      await this.lockMember(tx, memberId);
      const active = await this.credentials.activeQr(tx, memberId);
      if (active) {
        await this.blockLocked(tx, active.credential, input.reason);
      }
      return (await this.createQr(tx, memberId)).credential;
    });
  }

  async qrSecretForMe(): Promise<MemberQrSecret> {
    return this.db.transaction(async (tx) => {
      const memberId = await this.credentials.memberOfSignedInUserForUpdate(tx);
      if (!memberId) {
        throw memberNotFound();
      }
      const qr =
        (await this.credentials.activeQr(tx, memberId)) ?? (await this.createFirstQr(tx, memberId));
      return {
        handle: qr.handle,
        secret: base32Encode(this.decrypt(qr)),
        digits: QR_DIGITS,
        period: QR_STEP_SECONDS,
        serverTime: await this.credentials.now(tx),
      };
    });
  }

  private async lockMember(tx: Transaction, memberId: string): Promise<void> {
    if (!(await this.credentials.memberForUpdate(tx, memberId))) {
      throw memberNotFound();
    }
  }

  private async createFirstQr(tx: Transaction, memberId: string): Promise<StoredQr> {
    if (await this.credentials.hasAnyQr(tx, memberId)) {
      throw new AppError('QR_NOT_ISSUED', 409, 'This QR was blocked; staff have to reissue it.');
    }
    return this.createQr(tx, memberId);
  }

  private async blockLocked(
    tx: Transaction,
    credential: Credential,
    reason: string,
  ): Promise<Credential | null> {
    const blocked = await this.credentials.block(tx, credential.id, reason);
    if (!blocked) {
      return null;
    }
    await this.audit.record(tx, {
      action: 'block',
      entity: 'credential',
      entityId: credential.id,
      before: credential,
      after: blocked,
    });
    return blocked;
  }

  private async createQr(tx: Transaction, memberId: string): Promise<StoredQr> {
    for (let attempt = 0; attempt < QR_HANDLE_ATTEMPTS; attempt += 1) {
      const id = newId();
      const handle = newQrHandle();
      const qrSecret = this.cipher.encrypt(randomBytes(QR_SECRET_BYTES), {
        orgId: this.context.orgId,
        credentialId: id,
      });
      const credential = await this.credentials.insertQr(tx, { id, memberId, handle, qrSecret });
      if (credential) {
        await this.auditCreated(tx, credential);
        return { credential, handle, qrSecret };
      }
    }
    throw new Error(`No free QR handle after ${QR_HANDLE_ATTEMPTS} attempts.`);
  }

  private decrypt(qr: StoredQr): Uint8Array {
    return this.cipher.decrypt(qr.qrSecret, {
      orgId: this.context.orgId,
      credentialId: qr.credential.id,
    });
  }

  private async auditCreated(tx: Transaction, credential: Credential): Promise<void> {
    await this.audit.record(tx, {
      action: 'create',
      entity: 'credential',
      entityId: credential.id,
      before: null,
      after: credential,
    });
  }
}
