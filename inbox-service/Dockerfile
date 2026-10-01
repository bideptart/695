# Trimmed from Floatchat-web-app's docker/dockerfiles/rails.Dockerfile —
# no Vite/Node stage, since this is an API-only app with no JS assets
# (plan §7).
FROM ruby:3.4.4-slim AS builder

RUN apt-get update -qq && apt-get install -y --no-install-recommends \
    build-essential libpq-dev git \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
# Environment-fix (Phase 1 live verification) -- the builder stage must
# resolve/install gems against the REAL Gemfile.lock, not just Gemfile.
# Without Gemfile.lock here, bundler resolves its own versions during
# `docker build`, then the later `COPY . .` overwrites it with the real
# lockfile -- so `bundle install` at container start (docker-compose.yml's
# dev-convenience command) finds a mismatch and tries to install/compile
# the correct gems (e.g. msgpack's native extension) in the FINAL stage,
# which deliberately has no build-essential/gcc -- hence
# "You have to install development tools first." Copying both files here
# means the image's pre-built /usr/local/bundle already matches the real
# lockfile exactly, so the container-start bundle install is a fast no-op.
COPY Gemfile Gemfile.lock ./
RUN bundle install --jobs 4

COPY . .

FROM ruby:3.4.4-slim

RUN apt-get update -qq && apt-get install -y --no-install-recommends \
    libpq5 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=builder /usr/local/bundle /usr/local/bundle
COPY --from=builder /app /app

ENV RAILS_ENV=production RAILS_LOG_TO_STDOUT=true

EXPOSE 4132
CMD ["bundle", "exec", "puma", "-C", "config/puma.rb"]
