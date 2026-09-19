# Central policy registry rollout

This incremental bundle adds registry version 1 without replacing the later
voicemail-PIN rollout that already exists in production.

The registry is the authoritative catalogue for the eight currently governed
settings. It records each key's user path, allowed company/office/user scopes,
office section, value kind, consuming systems and deliberately deferred AI
consumers.

Runtime changes:

- `POST /api/site/policy/catalog` returns the authenticated admin catalogue;
- effective-setting responses include `policy_registry_version`;
- every resolved field includes its registry definition;
- office section validation is derived from the same registry;
- existing precedence, lock, version, history and outbox behavior is unchanged.

AI remains deferred. The catalogue names AI as a deferred consumer but does not
connect or enable any AI runtime.

The controller and router artifacts in this bundle were based on the live files
and retain all voicemail-PIN endpoints. The four service artifacts were built
from canonical TypeScript and checked against the live `companyRuleFlags`
helper.

Run on the API host as root:

```bash
bash install-on-104.sh
```

The installer creates a timestamped backup before copying files and restarts
only `default-api`.
