import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { loadBundledDataset } from '@bib/data';
import { createApp } from '../src/app.js';

const app = createApp(await loadBundledDataset());

interface Result {
  componentId: string;
  risk: string;
}

describe('read endpoints', () => {
  it('GET /api/health does not touch the data', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', auth: 'disabled' });
  });

  it('GET /api/graph returns the whole graph with edge risk', async () => {
    const res = await request(app).get('/api/graph');
    expect(res.status).toBe(200);
    expect(res.body.components).toHaveLength(60);
    expect(res.body.dependencies).toHaveLength(107);
    expect(res.body.dependencies[0]).toMatchObject({ id: 'L001', edgeRisk: 'Uncertain' });
  });

  it('GET /api/telemetry-insights classifies every declared edge', async () => {
    const res = await request(app).get('/api/telemetry-insights');
    expect(res.body.counts).toEqual({
      'declared+observed': 105,
      'declared-only': 2,
      'observed-only': 0,
    });
  });

  it('sets security headers and hides the framework', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('unknown routes return problem+json 404', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
  });
});

describe('POST /api/analyze', () => {
  it('returns explained results for a practice change', async () => {
    const res = await request(app)
      .post('/api/analyze')
      .send({ componentId: 'S034', changeType: 'Unavailable' });
    expect(res.status).toBe(200);
    expect((res.body.results as Result[]).map((r) => `${r.componentId}:${r.risk}`)).toEqual([
      'S032:High',
      'S038:High',
      'S039:High',
      'S037:Degraded',
    ]);
    expect(res.body.plan.actions[0]).toMatchObject({ rule: 'M2', priority: 'must' });
  });

  it('400 for an unknown change type, with the field named', async () => {
    const res = await request(app)
      .post('/api/analyze')
      .send({ componentId: 'S034', changeType: 'Melted' });
    expect(res.status).toBe(400);
    expect(res.body.problems[0]).toMatch(/^changeType:/);
  });

  it('404 for an unknown component', async () => {
    const res = await request(app)
      .post('/api/analyze')
      .send({ componentId: 'S999', changeType: 'Unavailable' });
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ title: 'Unknown component', status: 404 });
  });

  it('400 for malformed JSON without leaking a stack trace', async () => {
    const res = await request(app)
      .post('/api/analyze')
      .set('content-type', 'application/json')
      .send('{bad');
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/at .*\.js/);
  });
});

describe('POST /api/release', () => {
  it('merges several changes and names the change behind each label', async () => {
    const res = await request(app)
      .post('/api/release')
      .send({
        changes: [
          { componentId: 'S006', changeType: 'Unavailable' },
          { componentId: 's024', changeType: 'Auth incompatible' },
        ],
      });
    expect(res.status).toBe(200);
    expect(res.body.results.find((r: Result) => r.componentId === 'S027')).toMatchObject({
      risk: 'High',
      changeIndex: 1,
    });
    expect(res.body.compounding).toContain('S027');
    expect(res.body.testFirst[0].risk).toBe('High');
  });

  it('400 when the same change is listed twice', async () => {
    const change = { componentId: 'S034', changeType: 'Unavailable' };
    const res = await request(app)
      .post('/api/release')
      .send({ changes: [change, change] });
    expect(res.status).toBe(400);
    expect(res.body.problems[0]).toMatch(/listed twice/);
  });

  it('404 for an unknown component', async () => {
    const res = await request(app)
      .post('/api/release')
      .send({ changes: [{ componentId: 'S999', changeType: 'Unavailable' }] });
    expect(res.status).toBe(404);
  });
});

describe('POST /api/benchmark', () => {
  it('runs a JSON batch and reports unknown components per change', async () => {
    const res = await request(app)
      .post('/api/benchmark')
      .send({
        changes: [
          { id: 'J1', componentId: 'S052', changeType: 'Auth incompatible' },
          { id: 'J2', componentId: 'S999', changeType: 'Unavailable' },
        ],
      });
    expect(res.status).toBe(200);
    expect(res.body.summary.map((s: { status: string }) => s.status)).toEqual([
      'no exposed components',
      'error',
    ]);
  });

  it('accepts a CSV upload and returns CSV when asked', async () => {
    const res = await request(app)
      .post('/api/benchmark?format=csv')
      .set('content-type', 'text/csv')
      .send('change_id,component_id,change_type\nJ1,S060,API incompatible\n');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.text.split('\n')[1]).toMatch(/^J1,S060,API incompatible,S051,High,1,direct/);
  });

  it('accepts an xlsx upload with an Expected sheet and scores it', async () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.json_to_sheet([
        { change_id: 'H1', component_id: 'S060', change_type: 'API incompatible' },
      ]),
      'Changes',
    );
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.json_to_sheet([{ change_id: 'H1', component_id: 'S051', risk: 'High' }]),
      'Expected',
    );
    const file = Buffer.from(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Uint8Array);
    const res = await request(app)
      .post('/api/benchmark')
      .set('content-type', 'application/octet-stream')
      .send(file);
    expect(res.status).toBe(200);
    expect(res.body.score.micro.f1).toBe(1);
  });

  it('400 with readable problems for a file without a Changes sheet', async () => {
    const res = await request(app)
      .post('/api/benchmark')
      .set('content-type', 'text/csv')
      .send('foo,bar\n1,2\n');
    expect(res.status).toBe(400);
    expect(res.body.problems[0]).toMatch(/no Changes sheet/);
  });

  it('413 for an oversized upload', async () => {
    const res = await request(app)
      .post('/api/benchmark')
      .set('content-type', 'application/octet-stream')
      .send(Buffer.alloc(6 * 1024 * 1024));
    expect(res.status).toBe(413);
  });

  it('415 for an unsupported content type', async () => {
    const res = await request(app)
      .post('/api/benchmark')
      .set('content-type', 'text/plain')
      .send('hi');
    expect(res.status).toBe(415);
  });
});

describe('POST /api/discover', () => {
  const sampleZip = readFileSync(
    resolve(import.meta.dirname, '../../../data/samples/shop-microservices.zip'),
  );

  it('turns the sample repository zip into a graph with sources', async () => {
    const res = await request(app)
      .post('/api/discover')
      .set('content-type', 'application/zip')
      .send(sampleZip);
    expect(res.status).toBe(200);
    expect(res.body.stats).toMatchObject({ components: 11, dependencies: 16 });
    expect(res.body.dataset.components.map((c: { id: string }) => c.id)).toContain('orders-db');
    expect(res.body.warnings[0]).toMatch(/api\.stripe\.example/);
  });

  it('400 for a body that is not a zip', async () => {
    const res = await request(app)
      .post('/api/discover')
      .set('content-type', 'application/zip')
      .send(Buffer.from('not a zip'));
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      title: 'Invalid repository upload',
      detail: 'not a readable .zip file',
    });
  });

  it('discovers the bundled sample with one request', async () => {
    const withSample = createApp(await loadBundledDataset(), {
      sampleRepoZip: new Uint8Array(sampleZip),
    });
    const res = await request(withSample).post('/api/discover/sample');
    expect(res.body.stats).toMatchObject({ components: 11, dependencies: 16 });
    expect((await request(app).post('/api/discover/sample')).status).toBe(404);
  });

  it('415 when the content type is not zip', async () => {
    const res = await request(app)
      .post('/api/discover')
      .set('content-type', 'text/plain')
      .send('x');
    expect(res.status).toBe(415);
  });
});
