import os

from kafka import KafkaConsumer

consumer = KafkaConsumer("order-created", "payment-captured", bootstrap_servers=os.environ["KAFKA_BROKERS"])

for message in consumer:
    print(f"emailing customer about {message.topic}")
