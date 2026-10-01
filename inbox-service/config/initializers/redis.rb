# Chatwoot connects via a `ConnectionPool.new { Redis.new(...) }` (the
# `$alfred` global). A single shared connection is a simplification here —
# behaviorally equivalent for this scaffold's traffic, not a functional
# difference — since inbox-api doesn't yet have the concurrency profile
# (Puma with many worker threads under real load) that pooling protects
# against. Revisit if that changes.
$redis = Redis.new(url: ENV.fetch("REDIS_URL", "redis://localhost:6379/1"))
