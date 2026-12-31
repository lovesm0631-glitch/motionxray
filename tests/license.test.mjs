// Focus X-Ray — /api/verify-license unit + handler tests (fail-closed, cookie signing, Gumroad mapping).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIST_API = path.join(ROOT, 'dist', 'api', 'verify-license.js');
const SRC_API = path.join(ROOT, 'src', 'api', 'verify-license.cjs');
const TMP = path.join(ROOT, 'test-out', `verify-license-${process.pid}.cjs`);

fs.mkdirSync(path.join(ROOT, 'test-out'), { recursive: true });
fs.writeFileSync(TMP, fs.readFileSync(fs.existsSync(DIST_API) ? DIST_API : SRC_API, 'utf8'));
const api = createRequire(import.meta.url)(TMP);

const ENV_KEYS = ['GUMROAD_PRODUCT_ID', 'PRO_COOKIE_SECRET', 'GUMROAD_MAX_USES', 'PRO_TEST_KEY', 'PRO_LOCAL_VERIFY', 'VERCEL_ENV', 'VERCEL', 'NODE_ENV'];
function withEnv(vars, fn) {
  const saved = {};
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  for (const k of ENV_KEYS) delete process.env[k];
  Object.assign(process.env, vars);
  const restore = () => {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  };
  try {
    const r = fn();
    if (r && typeof r.then === 'function') return r.finally(restore);
    restore();
    return r;
  } catch (e) {
    restore();
    throw e;
  }
}

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: '',
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    end(b) {
      this.body += b ? String(b) : '';
    },
    json() {
      return JSON.parse(this.body || '{}');
    },
  };
}

function mockReq({ method = 'GET', headers = {}, body } = {}) {
  return { method, headers, body };
}

function stubFetch(impl) {
  const original = globalThis.fetch;
  globalThis.fetch = impl;
  return () => {
    globalThis.fetch = original;
  };
}

test('module exports and configuration helpers', () => {
  assert.equal(typeof api, 'function');
  assert.equal(api.PRO_COOKIE, 'mx_pro');
  assert.equal(api.MAX_LICENSE_ACTIVATIONS, 3);
  assert.equal(api.maxLicenseActivations({}), 3);
  assert.equal(api.maxLicenseActivations({ GUMROAD_MAX_USES: '5' }), 5);
  assert.equal(api.isConfigured({}), false);
  assert.equal(api.isConfigured({ GUMROAD_PRODUCT_ID: 'p' }), false);
  assert.equal(api.isConfigured({ PRO_COOKIE_SECRET: 's' }), false);
  assert.equal(api.isConfigured({ GUMROAD_PRODUCT_ID: 'p', PRO_COOKIE_SECRET: 's' }), true);
});

test('verifyLicense maps Gumroad responses: valid, refunded, chargebacked, ended, server failure, network error', async () => {
  const ok = await api.verifyLicense({
    licenseKey: 'KEY-1',
    env: { GUMROAD_PRODUCT_ID: 'pid', PRO_COOKIE_SECRET: 's' },
    fetchImpl: async (url, opts) => {
      assert.ok(url.endsWith('/v2/licenses/verify'));
      assert.ok(String(opts.body).includes('increment_uses_count=true'));
      return { ok: true, status: 200, json: async () => ({ success: true, uses: 1, purchase: { email: 'buyer@example.com', id: 'pur-1' } }) };
    },
  });
  assert.deepEqual(ok, { valid: true, email: 'buyer@example.com', purchaseId: 'pur-1' });

  const mk = (payload, status = 200) => async () => ({ ok: status < 400, status, json: async () => payload });
  const env = { GUMROAD_PRODUCT_ID: 'pid', PRO_COOKIE_SECRET: 's' };
  assert.equal((await api.verifyLicense({ licenseKey: 'k', env, fetchImpl: mk({ success: true, uses: 1, purchase: { email: 'a', id: 'b', refunded: true } }) })).reason, 'refunded');
  assert.equal((await api.verifyLicense({ licenseKey: 'k', env, fetchImpl: mk({ success: true, uses: 1, purchase: { email: 'a', id: 'b', chargebacked: true } }) })).reason, 'chargebacked');
  assert.equal((await api.verifyLicense({ licenseKey: 'k', env, fetchImpl: mk({ success: true, uses: 1, purchase: { email: 'a', id: 'b', subscription_ended_at: '2026-01-01' } }) })).reason, 'ended');
  assert.equal((await api.verifyLicense({ licenseKey: 'k', env, fetchImpl: mk({ success: false, message: 'That license does not exist' }, 404) })).reason, 'not_found');
  assert.equal((await api.verifyLicense({ licenseKey: 'k', env, fetchImpl: mk({ success: false, message: 'refunded' }, 422) })).reason, 'refunded');
  assert.equal((await api.verifyLicense({ licenseKey: 'k', env, fetchImpl: mk({ success: false }, 500) })).reason, 'failed');
  assert.equal((await api.verifyLicense({ licenseKey: 'k', env, fetchImpl: async () => { throw new Error('network'); } })).reason, 'failed');
  // device limit: uses 4 > 3
  assert.equal((await api.verifyLicense({ licenseKey: 'k', env, fetchImpl: mk({ success: true, uses: 4, purchase: { email: 'a', id: 'b' } }) })).reason, 'activation_limit_reached');
  assert.equal((await api.verifyLicense({ licenseKey: 'k', env: { ...env, GUMROAD_MAX_USES: '10' }, fetchImpl: mk({ success: true, uses: 4, purchase: { email: 'a', id: 'b' } }) })).valid, true);
  // missing product/key
  assert.equal((await api.verifyLicense({ licenseKey: 'k', env: {}, fetchImpl: mk({}) })).valid, false);
  assert.equal((await api.verifyLicense({ licenseKey: '', env, fetchImpl: mk({}) })).valid, false);
});

test('signed Pro cookie: reads back, rejects tampering, expiry and unconfigured deployments', () => {
  const env = { GUMROAD_PRODUCT_ID: 'pid', PRO_COOKIE_SECRET: 'secret-32-bytes-xxxxxxxxxxxxxx' };
  const now = 1_800_000_000_000;
  const token = api.signProToken({ email: 'buyer@example.com', purchaseId: 'pur-9' }, now, env);
  const read = api.readProToken(token, now + 1000, env);
  assert.equal(read.pro, true);
  assert.equal(read.email, 'buyer@example.com');
  assert.equal(api.readProToken(token, now + 400 * 24 * 3600 * 1000, env).pro, false);
  assert.equal(api.readProToken(token.slice(0, -2) + 'xx', now, env).pro, false);
  assert.equal(api.readProToken(token, now, {}).pro, false);
  assert.equal(api.readProToken('garbage', now, env).pro, false);
  assert.equal(api.readProToken(undefined, now, env).pro, false);
  assert.throws(() => api.signProToken({ email: 'a' }, now, {}));
});

test('GET/POST/DELETE handler: fail-closed when unconfigured', async () => {
  await withEnv({}, async () => {
    let res = mockRes();
    await api(mockReq({ method: 'GET' }), res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { ok: true, pro: false, email: null, configured: false });

    res = mockRes();
    await api(mockReq({ method: 'POST', headers: { 'accept-language': 'en-US' }, body: { key: 'ANY-KEY' } }), res);
    assert.equal(res.statusCode, 422);
    assert.equal(res.json().error, 'not_configured');
    assert.ok(res.json().message.includes('not configured'));

    res = mockRes();
    await api(mockReq({ method: 'POST', headers: { 'accept-language': 'ko-KR' }, body: { key: 'ANY-KEY' } }), res);
    assert.equal(res.statusCode, 422);
    assert.ok(res.json().message.includes('설정'));

    res = mockRes();
    await api(mockReq({ method: 'PUT' }), res);
    assert.equal(res.statusCode, 405);
    assert.equal(res.json().error, 'method_not_allowed');
  });
});

test('POST handler: empty key 400, valid key issues http-only mx_pro cookie, GET reads it back, DELETE clears it', async () => {
  const env = { GUMROAD_PRODUCT_ID: 'pid', PRO_COOKIE_SECRET: 'secret-32-bytes-xxxxxxxxxxxxxx' };
  const restore = stubFetch(async () => ({ ok: true, status: 200, json: async () => ({ success: true, uses: 1, purchase: { email: 'buyer@example.com', id: 'pur-1' } }) }));
  try {
    await withEnv(env, async () => {
      let res = mockRes();
      await api(mockReq({ method: 'POST', headers: { 'accept-language': 'en' }, body: { key: '' } }), res);
      assert.equal(res.statusCode, 400);
      assert.equal(res.json().error, 'empty');

      res = mockRes();
      await api(mockReq({ method: 'POST', headers: { 'accept-language': 'en' }, body: { key: 'VALID-KEY' } }), res);
      assert.equal(res.statusCode, 200);
      assert.equal(res.json().pro, true);
      assert.equal(res.json().email, 'buyer@example.com');
      const setCookie = res.headers['set-cookie'];
      assert.ok(setCookie && setCookie.startsWith('mx_pro='));
      assert.ok(setCookie.includes('HttpOnly') && setCookie.includes('SameSite=Lax') && setCookie.includes('Max-Age='));
      assert.ok(!setCookie.includes('VALID-KEY'), 'cookie must not store the key');
      const cookieVal = decodeURIComponent(setCookie.split(';')[0].slice('mx_pro='.length));

      res = mockRes();
      await api(mockReq({ method: 'GET', headers: { cookie: `other=1; mx_pro=${encodeURIComponent(cookieVal)}` } }), res);
      assert.equal(res.statusCode, 200);
      assert.equal(res.json().pro, true);
      assert.equal(res.json().email, 'buyer@example.com');
      assert.equal(res.json().configured, true);

      res = mockRes();
      await api(mockReq({ method: 'DELETE', headers: {} }), res);
      assert.equal(res.statusCode, 200);
      assert.ok(res.headers['set-cookie'].includes('Max-Age=0'));
    });
  } finally {
    restore();
  }
});

test('POST handler: refunded and device-limit responses from Gumroad map to 422/403 without a cookie', async () => {
  const env = { GUMROAD_PRODUCT_ID: 'pid', PRO_COOKIE_SECRET: 'secret-32-bytes-xxxxxxxxxxxxxx' };
  let restore = null;
  try {
    restore = stubFetch(async () => ({ ok: true, status: 200, json: async () => ({ success: true, uses: 1, purchase: { email: 'a', id: 'b', refunded: true } }) }));
    await withEnv(env, async () => {
      const res = mockRes();
      await api(mockReq({ method: 'POST', headers: { 'accept-language': 'en' }, body: { key: 'K' } }), res);
      assert.equal(res.statusCode, 422);
      assert.equal(res.json().error, 'refunded');
      assert.ok(!res.headers['set-cookie']);
    });
    restore();
    restore = stubFetch(async () => ({ ok: true, status: 200, json: async () => ({ success: true, uses: 4, purchase: { email: 'a', id: 'b' } }) }));
    await withEnv(env, async () => {
      const res = mockRes();
      await api(mockReq({ method: 'POST', headers: { 'accept-language': 'ko' }, body: { key: 'K' } }), res);
      assert.equal(res.statusCode, 403);
      assert.equal(res.json().error, 'activation_limit_reached');
      assert.ok(res.json().message.includes('3대'));
      assert.ok(!res.headers['set-cookie']);
    });
  } finally {
    if (restore) restore();
  }
});

test('PRO_TEST_KEY only works outside production; PRO_LOCAL_VERIFY shortcut is local-only', async () => {
  const env = { GUMROAD_PRODUCT_ID: 'pid', PRO_COOKIE_SECRET: 'secret-32-bytes-xxxxxxxxxxxxxx', PRO_TEST_KEY: 'TEST-KEY', PRO_LOCAL_VERIFY: 'not_found' };
  const restore = stubFetch(async () => ({ ok: false, status: 404, json: async () => ({ success: false, message: 'That license does not exist' }) }));
  try {
    await withEnv({ ...env, VERCEL_ENV: 'production' }, async () => {
      const res = mockRes();
      await api(mockReq({ method: 'POST', headers: { 'accept-language': 'en' }, body: { key: 'TEST-KEY' } }), res);
      assert.equal(res.statusCode, 422);
      assert.equal(res.json().error, 'not_found');
    });
  } finally {
    restore();
  }
  await withEnv({ ...env }, async () => {
    const res = mockRes();
    await api(mockReq({ method: 'POST', headers: { 'accept-language': 'en' }, body: { key: 'TEST-KEY' } }), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().pro, true);
    assert.equal(res.json().test, true);
    assert.ok(res.headers['set-cookie'].startsWith('mx_pro='));
  });
});

test('over-long keys are rejected with 422 not_found when configured', async () => {
  const env = { GUMROAD_PRODUCT_ID: 'pid', PRO_COOKIE_SECRET: 'secret-32-bytes-xxxxxxxxxxxxxx', PRO_LOCAL_VERIFY: 'not_found' };
  await withEnv(env, async () => {
    const res = mockRes();
    await api(mockReq({ method: 'POST', headers: { 'accept-language': 'en' }, body: { key: 'x'.repeat(200) } }), res);
    assert.equal(res.statusCode, 422);
    assert.equal(res.json().error, 'not_found');
  });
});
