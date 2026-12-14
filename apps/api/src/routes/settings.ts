import { createErrorEnvelope } from '@hmsjd/contracts';
import type { FastifyInstance } from 'fastify';
import { toNonNegativePaise } from '../domain/money.ts';
import type { SettingsStore } from '../repositories/settingsRepository.ts';

const MAX_THRESHOLD_PAISE = 100_000_000; // ₹10,00,000: a sanity cap, not a business rule.

/**
 * Settings the president can change (SSOT V-4, L-2). Changing the voucher threshold never alters
 * vouchers that already exist: each voucher keeps the approvals it was created with.
 */
export async function registerSettingsRoutes(app: FastifyInstance, store: SettingsStore): Promise<void> {
  app.get('/api/v1/settings', { config: { right: 'see_ledger' } }, async (request) => {
    const settings = await store.get(request.authContext?.membership.institutionId ?? '');
    return {
      settings: { hijriAdjustDays: settings.hijriAdjustDays, voucherThresholdPaise: settings.voucherThresholdPaise },
    };
  });

  app.put<{ Body: { hijriAdjustDays?: unknown; voucherThresholdPaise?: unknown } }>(
    '/api/v1/settings',
    { config: { right: 'manage_settings' } },
    async (request, reply) => {
      const auth = request.authContext;
      if (!auth) return reply.code(401).send(createErrorEnvelope('AUTH_REQUIRED', request.id));
      const body = request.body ?? {};
      const patch: { hijriAdjustDays?: -1 | 0 | 1; voucherThresholdPaise?: ReturnType<typeof toNonNegativePaise> } = {};
      if (body.hijriAdjustDays !== undefined) {
        if (body.hijriAdjustDays !== -1 && body.hijriAdjustDays !== 0 && body.hijriAdjustDays !== 1) {
          return reply.code(400).send(createErrorEnvelope('VALIDATION_FAILED', request.id));
        }
        patch.hijriAdjustDays = body.hijriAdjustDays;
      }
      if (body.voucherThresholdPaise !== undefined) {
        try {
          const paise = toNonNegativePaise(body.voucherThresholdPaise);
          if (paise <= 0 || paise > MAX_THRESHOLD_PAISE) throw new RangeError('out of range');
          patch.voucherThresholdPaise = paise;
        } catch {
          return reply.code(400).send(createErrorEnvelope('INVALID_MONEY', request.id));
        }
      }
      if (Object.keys(patch).length === 0) {
        return reply.code(400).send(createErrorEnvelope('VALIDATION_FAILED', request.id));
      }
      const institutionId = auth.membership.institutionId;
      const before = await store.get(institutionId);
      const settings = await store.save(institutionId, auth.membership.appUserId, patch);
      await store.appendAudit({
        institutionId,
        actorUserId: auth.membership.appUserId,
        action: 'settings.update',
        entityType: 'institution_setting',
        entityId: institutionId,
        metadata: {
          before: { hijriAdjustDays: before.hijriAdjustDays, voucherThresholdPaise: before.voucherThresholdPaise },
          after: { hijriAdjustDays: settings.hijriAdjustDays, voucherThresholdPaise: settings.voucherThresholdPaise },
        },
      });
      return {
        settings: { hijriAdjustDays: settings.hijriAdjustDays, voucherThresholdPaise: settings.voucherThresholdPaise },
      };
    },
  );
}
