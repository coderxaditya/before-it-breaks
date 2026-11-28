import os

import redis
from flask import Flask

app = Flask(__name__)
cache = redis.Redis.from_url(os.environ["REDIS_URL"])


@app.get("/stock/<sku>")
def stock(sku):
    return str(int(cache.get(f"stock:{sku}") or 0))
