import { createErrorEnvelope } from '@hmsjd/contracts';
import { hasRight, type Right, type Role } from '@hmsjd/permissions';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { type TokenVerifier, verifyBearerHeader } from '../auth/verifyToken.ts';
import { isPlatformOwner } from './platformOwner.ts';

export interface MembershipRecord {
  institutionId: string;
  appUserId: string;
  role: Role;
  canApproveVouchers: boolean;
  active: boolean;
}

export type MembershipLookup = (firebaseUid: string, institutionId: string) => Promise<MembershipRecord | null>;

export interface RoutePolicyConfig {
  public?: boolean;
  right?: Right;
  readOnly?: boolean;
  skipInstitutionCheck?: boolean;
  /** Owner-only route across masjids (verification decisions). Must also be in PLATFORM_ROUTES. */
  platformOwner?: boolean;
}

export interface AuthGuardOptions {
  nodeEnv: string;
  allowTestTokens?: boolean;
  verifier?: TokenVerifier;
  lookupMembership: MembershipLookup;
  /** Verified phone numbers of the platform owner. Empty means nobody can reach a platform route. */
  platformOwnerPhones?: readonly string[];
}

const PUBLIC_ROUTE_ALLOWLIST = new Set(['GET /api/v1/health', 'GET /api/v1/public/reports/:institutionId/:yearMonth']);
/** Routes that need a verified identity but act on the caller's own data, so no institution header. */
const NO_INSTITUTION_ROUTES = new Set([
  'POST /api/v1/auth/claim-invites',
  'GET /api/v1/me/memberships',
  'POST /api/v1/institutions',
]);
/**
 * Owner-only routes: they act across masjids, so no institution header and no membership. Reached only
 * when the verified phone is one of the platform owner phones; every masjid member, any role, gets 403.
 */
const PLATFORM_ROUTES = new Set([
  'GET /api/v1/platform/verifications',
  'GET /api/v1/platform/documents/:id',
  'POST /api/v1/platform/institutions/:id/decision',
]);

declare module 'fastify' {
  interface FastifyRequest {
    verifiedIdentity?: {
      uid: string;
      phoneNumber?: string;
    };
    authContext?: {
      firebaseUid: string;
      membership: MembershipRecord;
    };
  }
}

/**
 * Central Fastify authentication, tenancy, and permission guard (ADR-0001, ADR-0003, ADR-0019).
 */
export function registerAuthGuard(app: FastifyInstance, options: AuthGuardOptions): void {
  app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    const routePath = request.routeOptions.url ?? request.url.split('?')[0];
    const routeKey = `${request.method} ${routePath}`;
    const policy = (request.routeOptions.config as RoutePolicyConfig | undefined) ?? {};

    if (policy.public && PUBLIC_ROUTE_ALLOWLIST.has(routeKey)) {
      return;
    }

    const identity = await verifyBearerHeader(request.headers.authorization, {
      nodeEnv: options.nodeEnv,
      allowTestTokens: options.allowTestTokens,
      verifier: options.verifier,
    });

    if (!identity) {
      return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
    }

    request.verifiedIdentity = identity;

    if (PLATFORM_ROUTES.has(routeKey) || policy.platformOwner) {
      // Both the allow-list and the route's own flag must agree, and the phone must be an owner phone.
      if (
        policy.platformOwner &&
        PLATFORM_ROUTES.has(routeKey) &&
        isPlatformOwner(identity.phoneNumber, options.platformOwnerPhones ?? [])
      ) {
        return;
      }
      return reply.code(403).send(createErrorEnvelope('FORBIDDEN', request.id));
    }

    if (policy.skipInstitutionCheck && NO_INSTITUTION_ROUTES.has(routeKey)) {
      return;
    }

    if (!policy.right) {
      return reply.code(403).send(createErrorEnvelope('FORBIDDEN', request.id));
    }

    const institutionHeader = request.headers['x-institution-id'];
    const institutionId = typeof institutionHeader === 'string' ? institutionHeader.trim() : '';
    if (!institutionId) {
      return reply.code(403).send(createErrorEnvelope('INSTITUTION_REQUIRED', request.id));
    }

    const membership = await options.lookupMembership(identity.uid, institutionId);
    if (!membership || !membership.active || membership.institutionId !== institutionId) {
      return reply.code(403).send(createErrorEnvelope('FORBIDDEN', request.id));
    }

    const allowed = hasRight(membership.role, policy.right, {
      canApproveVouchers: membership.canApproveVouchers,
      readOnly: policy.readOnly,
    });

    if (!allowed) {
      return reply.code(403).send(createErrorEnvelope('FORBIDDEN', request.id));
    }

    request.authContext = {
      firebaseUid: identity.uid,
      membership,
    };
  });
}
