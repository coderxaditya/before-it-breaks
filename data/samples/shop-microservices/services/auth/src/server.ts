import express from 'express';
import { Pool } from 'pg';

const db = new Pool({ connectionString: process.env.DATABASE_URL });
const app = express();

app.get('/verify', async (req, res) => {
  const { rows } = await db.query('select user_id from sessions where token = $1', [req.headers.cookie]);
  res.status(rows.length > 0 ? 200 : 401).end();
});

app.listen(4000);
