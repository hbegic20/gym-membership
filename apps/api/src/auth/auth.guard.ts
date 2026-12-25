import { USER_ROLES, type UserRole } from '@gym/shared';
import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request } from 'express';
import { RequestContext } from '../context/request-context';
import { AppError } from '../errors/app-error';
import { ACCESS_RULE, decideAccess, type AccessRule } from './access';
import { AUTH, type Auth } from './auth';

interface SignedInUser {
  id: string;
  orgId: string;
  role: UserRole;
}

function toSignedInUser(user: { id: string; orgId?: unknown; role?: unknown }): SignedInUser {
  const role = USER_ROLES.find((candidate) => candidate === user.role);
  if (typeof user.orgId !== 'string' || !role) {
    throw new Error('The session user has no valid gym or role.');
  }
  return { id: user.id, orgId: user.orgId, role };
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(RequestContext) private readonly context: RequestContext,
  ) {}

  async canActivate(execution: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.getAllAndOverride<AccessRule | undefined>(ACCESS_RULE, [
      execution.getHandler(),
      execution.getClass(),
    ]);
    if (rule?.kind === 'public') {
      return true;
    }

    const user = rule ? await this.signedInUser(execution) : null;
    switch (decideAccess(rule, user?.role ?? null)) {
      case 'allow':
        if (user) {
          this.context.enter({ orgId: user.orgId, userId: user.id, role: user.role });
        }
        return true;
      case 'unauthenticated':
        throw new AppError('UNAUTHENTICATED', 401, 'Sign in first.');
      case 'forbidden':
        throw new AppError('FORBIDDEN', 403, 'You are not allowed to do this.');
      case 'undeclared':
        throw new Error(
          `${execution.getClass().name}.${execution.getHandler().name} declares no access rule.`,
        );
    }
  }

  private async signedInUser(execution: ExecutionContext): Promise<SignedInUser | null> {
    const request = execution.switchToHttp().getRequest<Request>();
    const session = await this.auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    return session ? toSignedInUser(session.user) : null;
  }
}
