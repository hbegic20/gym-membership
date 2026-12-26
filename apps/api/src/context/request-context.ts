import type { UserRole } from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { ClsService, type ClsStore } from 'nestjs-cls';

export interface RequestScope {
  orgId: string;
  userId?: string;
  role?: UserRole;
  deviceId?: string;
}

interface ContextStore extends ClsStore {
  orgId?: string;
  userId?: string;
  role?: UserRole;
  deviceId?: string;
}

@Injectable()
export class RequestContext {
  constructor(@Inject(ClsService) private readonly cls: ClsService<ContextStore>) {}

  get orgId(): string {
    const orgId = this.cls.isActive() ? this.cls.get('orgId') : undefined;
    if (!orgId) {
      throw new Error('No gym in the request context. Resolve it in a guard before querying.');
    }
    return orgId;
  }

  get userId(): string | undefined {
    return this.cls.isActive() ? this.cls.get('userId') : undefined;
  }

  get role(): UserRole | undefined {
    return this.cls.isActive() ? this.cls.get('role') : undefined;
  }

  get deviceId(): string | undefined {
    return this.cls.isActive() ? this.cls.get('deviceId') : undefined;
  }

  get requestId(): string | undefined {
    return this.cls.isActive() ? this.cls.getId() : undefined;
  }

  enter(scope: RequestScope): void {
    if (this.cls.get('orgId')) {
      throw new Error(
        'The request context was already entered; a request belongs to one gym and one actor.',
      );
    }
    this.cls.set('orgId', scope.orgId);
    if (scope.userId) {
      this.cls.set('userId', scope.userId);
    }
    if (scope.role) {
      this.cls.set('role', scope.role);
    }
    if (scope.deviceId) {
      this.cls.set('deviceId', scope.deviceId);
    }
  }
}
