import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { loadBundledDataset } from '@bib/data';
import { createApp } from '../src/app.js';
import type { VerifyToken } from '../src/auth.js';
import { loadConfig } from '../src/config.js';

const dataset = await loadBundledDataset();
const WEB = 'https://before-it-breaks.vercel.app';
const verifyToken: VerifyToken = (token) =>
  Promise.resolve(token === 'good' ? { id: 'u1', email: 'a@team.test' } : null);
const app = createApp(dataset, { verifyToken, corsOrigins: [WEB] });

describe('CORS for a separately hosted web app', () => {
  it('answers the preflight before the login check', async () => {
    const res = await request(app)
      .options('/api/analyze')
      .set('origin', WEB)
      .set('access-control-request-method', 'POST')
      .set('access-control-request-headers', 'authorization, content-type');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(WEB);
    expect(res.headers['access-control-allow-headers']).toMatch(/authorization/);
  });

  it('echoes the allowed origin on real responses, and still enforces login', async () => {
    const ok = await request(app)
      .get('/api/graph')
      .set('origin', WEB)
      .set('authorization', 'Bearer good');
    expect(ok.status).toBe(200);
    expect(ok.headers['access-control-allow-origin']).toBe(WEB);
    const denied = await request(app).get('/api/graph').set('origin', WEB);
    expect(denied.status).toBe(401);
  });

  it('gives no CORS headers to other origins', async () => {
    const res = await request(app).options('/api/graph').set('origin', 'https://evil.test');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.status).toBe(401);
  });

  it('is off by default (same origin only)', async () => {
    const res = await request(createApp(dataset)).get('/api/health').set('origin', WEB);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('reads CORS_ORIGINS as a comma-separated list, ignoring trailing slashes', () => {
    const config = loadConfig({
      AUTH_DISABLED: 'true',
      CORS_ORIGINS: ` ${WEB}/ , http://localhost:5173`,
    });
    expect(config.corsOrigins).toEqual([WEB, 'http://localhost:5173']);
  });
});
