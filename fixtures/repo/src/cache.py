import os

REDIS = os.getenv("REDIS_URL")
TTL = os.environ["CACHE_TTL"]
SENTRY = os.environ.get("SENTRY_DSN")


def connect():
    return REDIS, int(TTL), SENTRY
