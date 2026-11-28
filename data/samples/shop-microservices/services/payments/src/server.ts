import express from 'express';
import { Kafka } from 'kafkajs';

const producer = new Kafka({ brokers: [process.env.KAFKA_BROKERS ?? ''] }).producer();
const app = express();

app.post('/charges', async (req, res) => {
  const caller = await fetch(`${process.env.AUTH_URL}/verify`, { headers: { cookie: req.headers.cookie ?? '' } });
  if (!caller.ok) return res.status(401).end();
  const charge = await fetch('https://api.stripe.example/v1/charges', { method: 'POST', body: JSON.stringify(req.body) });
  await producer.send({ topic: 'payment-captured', messages: [{ value: await charge.text() }] });
  res.status(201).end();
});

app.listen(4200);
