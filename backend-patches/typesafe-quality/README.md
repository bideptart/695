# TypeSafe AI Quality reports

## Scope

Adds tenant-scoped reports for interaction resolution, policy adherence, factual consistency, escalation risk, closing sentiment, predicted CSAT, confidence and AI tags.

TypeSafe receives a bounded transcript only while evaluating. Unified stores the structured answers, model name, confidence and tags; it does not copy the transcript into the quality table.

## Runtime configuration

- `TYPESAFE_API_KEY` (required to evaluate new calls)
- `TYPESAFE_API_URL` (optional; defaults to `https://api.typesafe.ai/v1/systemone`)
- `TYPESAFE_MODEL` (optional; defaults to `jev-latest`)

The read-only report works without the key and returns existing stored evaluations. New evaluations run after a successful AI call recap and never turn a successful recap into a failed request.

## Deployment order

1. Apply the migration on the main database.
2. Copy `src/services/ai/AiQualityService.ts` into the active default-api source.
3. Apply `AiCallRecapService.patch` and `aiRoute.patch`.
4. Set `TYPESAFE_API_KEY` in the PM2 environment without printing it to logs.
5. Build default-api and run contract tests.
6. Deploy the frontend only after the API health and tenant-isolation probes pass.

Production deployment requires a separate owner approval.
