mkdir -p "$RUNNER_TEMP/ci-env"
echo 'VITE_API_BASE_URL=https://ci.invalid' > "$RUNNER_TEMP/ci-env/.env"
MCM_ENV_DIR="$RUNNER_TEMP/ci-env" npx vite build
