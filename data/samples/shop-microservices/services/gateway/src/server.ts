import express from 'express';

const app = express();
const AUTH_URL = process.env.AUTH_URL;
const ORDERS_URL = process.env.ORDERS_URL;

app.use(async (req, res, next) => {
  // Every request is authenticated first; no session, no access.
  const session = await fetch(`${AUTH_URL}/verify`, { headers: { cookie: req.headers.cookie ?? '' } });
  if (!session.ok) return res.status(401).end();
  next();
});

app.post('/orders', async (req, res) => {
  const created = await fetch(`${ORDERS_URL}/orders`, { method: 'POST', body: JSON.stringify(req.body) });
  res.status(created.status).send(await created.text());
});

app.listen(8080);
