import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { loadBundledDataset } from '@bib/data';
import { createApp } from '../src/app.js';
import { AuthUnavailableError, type VerifyToken } from '../src/auth.js';
import { loadConfig } from '../src/config.js';

const dataset = await loadBundledDataset();

// Stands in for Supabase: one valid token, everything else rejected.
const fakeVerify: VerifyToken = (token) => {
  if (token === 'down') return Promise.reject(new AuthUnavailableError('network'));
  return Promise.resolve(token === 'good-token' ? { id: 'user-1', email: 'a@team.test' } : null);
};
const app = createApp(dataset, { verifyToken: fakeVerify });

describe('login required (Supabase enabled)', () => {
  it('keeps /api/health open', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.auth).toBe('supabase');
  });

  it('401 without a token, as problem+json', async () => {
    const res = await request(app).get('/api/graph');
    expect(res.status).toBe(401);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body.title).toBe('Sign-in required');
  });

  it('401 for an invalid or expired token', async () => {
    const res = await request(app).get('/api/graph').set('authorization', 'Bearer stolen');
    expect(res.status).toBe(401);
    expect(res.body.title).toBe('Invalid or expired session');
  });

  it('503 when Supabase cannot be reached', async () => {
    const res = await request(app).get('/api/graph').set('authorization', 'Bearer down');
    expect(res.status).toBe(503);
  });

  it('serves the API and the current user with a valid token', async () => {
    const graph = await request(app).get('/api/graph').set('authorization', 'Bearer good-token');
    expect(graph.status).toBe(200);
    const me = await request(app).get('/api/me').set('authorization', 'Bearer good-token');
    expect(me.body.user).toEqual({ id: 'user-1', email: 'a@team.test' });
  });

  it('protects uploads too', async () => {
    const res = await request(app)
      .post('/api/benchmark')
      .set('content-type', 'text/csv')
      .send('change_id,component_id,change_type\nJ1,S034,Unavailable\n');
    expect(res.status).toBe(401);
  });
});

describe('demo bypass (AUTH_DISABLED)', () => {
  it('serves everything without a token', async () => {
    const open = createApp(dataset);
    expect((await request(open).get('/api/graph')).status).toBe(200);
    expect((await request(open).get('/api/me')).body).toEqual({ user: null });
  });
});

describe('loadConfig', () => {
  it('refuses to start without Supabase keys unless login is disabled', () => {
    expect(() => loadConfig({})).toThrow(/SUPABASE_URL and SUPABASE_ANON_KEY/);
    expect(loadConfig({ AUTH_DISABLED: 'true' }).supabase).toBeNull();
  });

  it('reads Supabase settings', () => {
    const config = loadConfig({
      SUPABASE_URL: 'https://x.supabase.co',
      SUPABASE_ANON_KEY: 'anon',
      PORT: '4000',
    });
    expect(config).toEqual({
      port: 4000,
      supabase: { url: 'https://x.supabase.co', anonKey: 'anon' },
      corsOrigins: [],
    });
  });
});
