import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { InMemoryMemberStore } from '../src/repositories/memberRepository.ts';
import type { UnitOfWork } from '../src/repositories/unitOfWork.ts';
import { RollbackWith } from '../src/db/tenantTx.ts';

// Rule 6 (E-SYNC): the COMMIT must finish before any byte of the answer leaves, even when a handler
// answers with reply.code(201).send(...) instead of returning the payload.

async function setup(unitOfWork: UnitOfWork) {
  const memberStore = new InMemoryMemberStore();
  const { institution } = await memberStore.registerInstitution({
    name: 'Commit Masjid',
    town: 'T',
    firebaseUid: 'cbs-pres',
    phoneE164: '+910000000091',
  });
  const app = await buildApp({ nodeEnv: 'test', allowTestTokens: true, memberStore, unitOfWork });
  app.post('/api/v1/test/send201', { config: { right: 'manage_members' } }, async (_request, reply) => {
    return reply.code(201).send({ ok: true });
  });
  app.post('/api/v1/test/send409', { config: { right: 'manage_members' } }, async (_request, reply) => {
    return reply.code(409).send({ ok: false });
  });
  const post = (url: string) =>
    app.inject({
      method: 'POST',
      url,
      headers: { authorization: 'Bearer test:cbs-pres|+910000000091', 'x-institution-id': institution.id },
    });
  return { app, post };
}

test('commit before send: a 201 sent with reply.send reaches the client only after the commit', async () => {
  const state = { committed: false };
  const slowCommit: UnitOfWork = {
    async run(_id, fn) {
      const result = await fn();
      await new Promise((r) => setTimeout(r, 60));
      state.committed = true;
      return result;
    },
  };
  const { app, post } = await setup(slowCommit);
  try {
    const res = await post('/api/v1/test/send201');
    assert.equal(res.statusCode, 201, res.body);
    assert.equal(state.committed, true, 'the answer left before the commit finished');
  } finally {
    await app.close();
  }
});

test('commit before send: when the commit fails the client gets a 500, never the 201', async () => {
  const failingCommit: UnitOfWork = {
    async run(_id, fn) {
      await fn();
      throw new Error('COMMIT failed');
    },
  };
  const { app, post } = await setup(failingCommit);
  try {
    const res = await post('/api/v1/test/send201');
    assert.equal(res.statusCode, 500, res.body);
  } finally {
    await app.close();
  }
});

test('commit before send: an error status sent with reply.send is still rolled back, then answered', async () => {
  const state = { rolledBack: false };
  const unit: UnitOfWork = {
    async run(_id, fn) {
      try {
        return await fn();
      } catch (error) {
        if (error instanceof RollbackWith) {
          state.rolledBack = true;
          return error.value as never;
        }
        throw error;
      }
    },
  };
  const { app, post } = await setup(unit);
  try {
    const res = await post('/api/v1/test/send409');
    assert.equal(res.statusCode, 409, res.body);
    assert.equal(state.rolledBack, true);
  } finally {
    await app.close();
  }
});
