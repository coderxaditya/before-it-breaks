import express from 'express';
import { Kafka } from 'kafkajs';
import { Pool } from 'pg';

const db = new Pool({ connectionString: process.env.DATABASE_URL });
const producer = new Kafka({ brokers: [process.env.KAFKA_BROKERS ?? ''] }).producer();
const app = express();
const stockCache = new Map<string, number>();

async function stockLevel(sku: string): Promise<number> {
  try {
    const res = await fetch(`${process.env.INVENTORY_URL}/stock/${sku}`);
    const level = Number(await res.text());
    stockCache.set(sku, level);
    return level;
  } catch {
    // Inventory is optional: fall back to the last cached level.
    return stockCache.get(sku) ?? 0;
  }
}

app.post('/orders', async (req, res) => {
  if ((await stockLevel(req.body.sku)) < 1) return res.status(409).end();
  const charge = await fetch(`${process.env.PAYMENTS_URL}/charges`, { method: 'POST', body: JSON.stringify(req.body) });
  if (!charge.ok) throw new Error('payment failed');
  const { rows } = await db.query('insert into orders(sku) values ($1) returning id', [req.body.sku]);
  await producer.send({ topic: 'order-created', messages: [{ value: JSON.stringify(rows[0]) }] });
  res.status(201).json(rows[0]);
});

app.listen(4100);
