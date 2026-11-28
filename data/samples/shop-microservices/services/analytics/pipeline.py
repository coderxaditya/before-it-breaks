import os

import psycopg
from kafka import KafkaConsumer

orders_db = psycopg.connect(os.environ["ORDERS_DB_URL"])
consumer = KafkaConsumer("order-created", bootstrap_servers=os.environ["KAFKA_BROKERS"])

for message in consumer:
    with orders_db.cursor() as cur:
        cur.execute("select count(*) from orders")
