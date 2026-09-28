# BENCHMARKS-PA8

Measured on **134.119.214.215 ("215"), MySQL 8.0 in container pa-test-pa8 on 127.0.0.1:33618**, 2026-09-21T11:03:15.570Z.

Nothing in this measurement touched 104.194.8.181. Every tenant schema and every
call row is synthetic.

## L1 — reporting fan-out across 83 tenant databases

| Figure | Value |
|---|---|
| Tenant databases | 83 |
| Calls per tenant | 12 |
| Tenants completed | 83 |
| Tenants failed | 0 |
| **Connection ceiling** | **2** |
| **Peak collector connections, measured on the server** | **1** |
| Peak collector connections, counted in process | 1 |
| Peak total connections on the server during the run | 5 |
| Samples taken | 37 |
| Whole collection | 608 ms |
| Per tenant | 7.3 ms |
| Fact rows written | 83 |
| Back-off events | 0 |

**Pass condition (pack L1):** a full cross-tenant report runs with no rise in
MySQL connection count beyond a stated ceiling. The stated ceiling is
2. The peak measured on the server was 1.

**The control that makes this meaningful:** the sampler saw at least one
collector connection while the run was in progress, so a peak of
1 is a measurement and not an empty query.

**What this does NOT say.** 215 is a much larger machine than 104.194.8.181,
the data is synthetic and small, and no call was being set up at the time. It
says the collector holds the ceiling. It does not say what the collector does
to call setup time on the live box.

# BENCHMARKS-PA8

Measured on **134.119.214.215 ("215"), MySQL 8.0 in container pa-test-pa8 on 127.0.0.1:33618**, 2026-09-21T11:11:02.353Z.

Nothing in this measurement touched 104.194.8.181. Every tenant schema and every
call row is synthetic.

## L1 — reporting fan-out across 83 tenant databases

| Figure | Value |
|---|---|
| Tenant databases | 83 |
| Calls per tenant | 12 |
| Tenants completed | 83 |
| Tenants failed | 0 |
| **Connection ceiling** | **2** |
| **Peak collector connections, measured on the server** | **1** |
| Peak collector connections, counted in process | 1 |
| Peak total connections on the server during the run | 5 |
| Samples taken | 37 |
| Whole collection | 587 ms |
| Per tenant | 7.1 ms |
| Fact rows written | 83 |
| Back-off events | 0 |

**Pass condition (pack L1):** a full cross-tenant report runs with no rise in
MySQL connection count beyond a stated ceiling. The stated ceiling is
2. The peak measured on the server was 1.

**The control that makes this meaningful:** the sampler saw at least one
collector connection while the run was in progress, so a peak of
1 is a measurement and not an empty query.

**What this does NOT say.** 215 is a much larger machine than 104.194.8.181,
the data is synthetic and small, and no call was being set up at the time. It
says the collector holds the ceiling. It does not say what the collector does
to call setup time on the live box.

# BENCHMARKS-PA8

Measured on **134.119.214.215 ("215"), MySQL 8.0 in container pa-test-pa8 on 127.0.0.1:33618**, 2026-09-21T11:12:35.931Z.

Nothing in this measurement touched 104.194.8.181. Every tenant schema and every
call row is synthetic.

## L1 — reporting fan-out across 83 tenant databases

| Figure | Value |
|---|---|
| Tenant databases | 83 |
| Calls per tenant | 12 |
| Tenants completed | 83 |
| Tenants failed | 0 |
| **Connection ceiling** | **2** |
| **Peak collector connections, measured on the server** | **1** |
| Peak collector connections, counted in process | 1 |
| Peak total connections on the server during the run | 5 |
| Samples taken | 32 |
| Whole collection | 505 ms |
| Per tenant | 6.1 ms |
| Fact rows written | 83 |
| Back-off events | 0 |

**Pass condition (pack L1):** a full cross-tenant report runs with no rise in
MySQL connection count beyond a stated ceiling. The stated ceiling is
2. The peak measured on the server was 1.

**The control that makes this meaningful:** the sampler saw at least one
collector connection while the run was in progress, so a peak of
1 is a measurement and not an empty query.

**What this does NOT say.** 215 is a much larger machine than 104.194.8.181,
the data is synthetic and small, and no call was being set up at the time. It
says the collector holds the ceiling. It does not say what the collector does
to call setup time on the live box.

# BENCHMARKS-PA8

Measured on **134.119.214.215 ("215"), MySQL 8.0 in container pa-test-pa8 on 127.0.0.1:33618**, 2026-09-21T11:15:26.862Z.

Nothing in this measurement touched 104.194.8.181. Every tenant schema and every
call row is synthetic.

## L1 — reporting fan-out across 83 tenant databases

| Figure | Value |
|---|---|
| Tenant databases | 83 |
| Calls per tenant | 12 |
| Tenants completed | 83 |
| Tenants failed | 0 |
| **Connection ceiling** | **2** |
| **Peak collector connections, measured on the server** | **1** |
| Peak collector connections, counted in process | 1 |
| Peak total connections on the server during the run | 5 |
| Samples taken | 35 |
| Whole collection | 562 ms |
| Per tenant | 6.8 ms |
| Fact rows written | 83 |
| Back-off events | 0 |

**Pass condition (pack L1):** a full cross-tenant report runs with no rise in
MySQL connection count beyond a stated ceiling. The stated ceiling is
2. The peak measured on the server was 1.

**The control that makes this meaningful:** the sampler saw at least one
collector connection while the run was in progress, so a peak of
1 is a measurement and not an empty query.

**What this does NOT say.** 215 is a much larger machine than 104.194.8.181,
the data is synthetic and small, and no call was being set up at the time. It
says the collector holds the ceiling. It does not say what the collector does
to call setup time on the live box.

# BENCHMARKS-PA8

Measured on **134.119.214.215 ("215"), MySQL 8.0 in container pa-test-pa8 on 127.0.0.1:33618**, 2026-09-21T11:16:02.373Z.

Nothing in this measurement touched 104.194.8.181. Every tenant schema and every
call row is synthetic.

## L1 — reporting fan-out across 83 tenant databases

| Figure | Value |
|---|---|
| Tenant databases | 83 |
| Calls per tenant | 12 |
| Tenants completed | 83 |
| Tenants failed | 0 |
| **Connection ceiling** | **2** |
| **Peak collector connections, measured on the server** | **1** |
| Peak collector connections, counted in process | 1 |
| Peak total connections on the server during the run | 5 |
| Samples taken | 37 |
| Whole collection | 616 ms |
| Per tenant | 7.4 ms |
| Fact rows written | 83 |
| Back-off events | 0 |

**Pass condition (pack L1):** a full cross-tenant report runs with no rise in
MySQL connection count beyond a stated ceiling. The stated ceiling is
2. The peak measured on the server was 1.

**The control that makes this meaningful:** the sampler saw at least one
collector connection while the run was in progress, so a peak of
1 is a measurement and not an empty query.

**What this does NOT say.** 215 is a much larger machine than 104.194.8.181,
the data is synthetic and small, and no call was being set up at the time. It
says the collector holds the ceiling. It does not say what the collector does
to call setup time on the live box.

# BENCHMARKS-PA8

Measured on **134.119.214.215 ("215"), MySQL 8.0 in container pa-test-pa8 on 127.0.0.1:33618**, 2026-09-21T12:04:58.569Z.

Nothing in this measurement touched 104.194.8.181. Every tenant schema and every
call row is synthetic.

## L1 — reporting fan-out across 83 tenant databases

| Figure | Value |
|---|---|
| Tenant databases | 83 |
| Calls per tenant | 12 |
| Tenants completed | 83 |
| Tenants failed | 0 |
| **Connection ceiling** | **2** |
| **Peak collector connections, measured on the server** | **1** |
| Peak collector connections, counted in process | 1 |
| Peak total connections on the server during the run | 5 |
| Samples taken | 31 |
| Whole collection | 487 ms |
| Per tenant | 5.9 ms |
| Fact rows written | 83 |
| Back-off events | 0 |

**Pass condition (pack L1):** a full cross-tenant report runs with no rise in
MySQL connection count beyond a stated ceiling. The stated ceiling is
2. The peak measured on the server was 1.

**The control that makes this meaningful:** the sampler saw at least one
collector connection while the run was in progress, so a peak of
1 is a measurement and not an empty query.

**What this does NOT say.** 215 is a much larger machine than 104.194.8.181,
the data is synthetic and small, and no call was being set up at the time. It
says the collector holds the ceiling. It does not say what the collector does
to call setup time on the live box.

# BENCHMARKS-PA8

Measured on **134.119.214.215 ("215"), MySQL 8.0 in container pa-test-pa8 on 127.0.0.1:33618**, 2026-09-22T11:46:33.448Z.

Nothing in this measurement touched 104.194.8.181. Every tenant schema and every
call row is synthetic.

## L1 — reporting fan-out across 83 tenant databases

| Figure | Value |
|---|---|
| Tenant databases | 83 |
| Calls per tenant | 12 |
| Tenants completed | 83 |
| Tenants failed | 0 |
| **Connection ceiling** | **2** |
| **Peak collector connections, measured on the server** | **1** |
| Peak collector connections, counted in process | 1 |
| Peak total connections on the server during the run | 8 |
| Samples taken | 40 |
| Whole collection | 657 ms |
| Per tenant | 7.9 ms |
| Fact rows written | 83 |
| Back-off events | 0 |

**Pass condition (pack L1):** a full cross-tenant report runs with no rise in
MySQL connection count beyond a stated ceiling. The stated ceiling is
2. The peak measured on the server was 1.

**The control that makes this meaningful:** the sampler saw at least one
collector connection while the run was in progress, so a peak of
1 is a measurement and not an empty query.

**What this does NOT say.** 215 is a much larger machine than 104.194.8.181,
the data is synthetic and small, and no call was being set up at the time. It
says the collector holds the ceiling. It does not say what the collector does
to call setup time on the live box.

# BENCHMARKS-PA8

Measured on **134.119.214.215 ("215"), MySQL 8.0 in container pa-test-pa8 on 127.0.0.1:33618**, 2026-09-22T11:49:48.184Z.

Nothing in this measurement touched 104.194.8.181. Every tenant schema and every
call row is synthetic.

## L1 — reporting fan-out across 83 tenant databases

| Figure | Value |
|---|---|
| Tenant databases | 83 |
| Calls per tenant | 12 |
| Tenants completed | 83 |
| Tenants failed | 0 |
| **Connection ceiling** | **2** |
| **Peak collector connections, measured on the server** | **1** |
| Peak collector connections, counted in process | 1 |
| Peak total connections on the server during the run | 8 |
| Samples taken | 37 |
| Whole collection | 589 ms |
| Per tenant | 7.1 ms |
| Fact rows written | 83 |
| Back-off events | 0 |

**Pass condition (pack L1):** a full cross-tenant report runs with no rise in
MySQL connection count beyond a stated ceiling. The stated ceiling is
2. The peak measured on the server was 1.

**The control that makes this meaningful:** the sampler saw at least one
collector connection while the run was in progress, so a peak of
1 is a measurement and not an empty query.

**What this does NOT say.** 215 is a much larger machine than 104.194.8.181,
the data is synthetic and small, and no call was being set up at the time. It
says the collector holds the ceiling. It does not say what the collector does
to call setup time on the live box.

# BENCHMARKS-PA8

Measured on **134.119.214.215 ("215"), MySQL 8.0 in container pa-test-int on 127.0.0.1:33620**, 2026-09-22T11:54:15.936Z.

Nothing in this measurement touched 104.194.8.181. Every tenant schema and every
call row is synthetic.

## L1 — reporting fan-out across 83 tenant databases

| Figure | Value |
|---|---|
| Tenant databases | 83 |
| Calls per tenant | 12 |
| Tenants completed | 83 |
| Tenants failed | 0 |
| **Connection ceiling** | **2** |
| **Peak collector connections, measured on the server** | **1** |
| Peak collector connections, counted in process | 1 |
| Peak total connections on the server during the run | 8 |
| Samples taken | 48 |
| Whole collection | 783 ms |
| Per tenant | 9.4 ms |
| Fact rows written | 83 |
| Back-off events | 0 |

**Pass condition (pack L1):** a full cross-tenant report runs with no rise in
MySQL connection count beyond a stated ceiling. The stated ceiling is
2. The peak measured on the server was 1.

**The control that makes this meaningful:** the sampler saw at least one
collector connection while the run was in progress, so a peak of
1 is a measurement and not an empty query.

**What this does NOT say.** 215 is a much larger machine than 104.194.8.181,
the data is synthetic and small, and no call was being set up at the time. It
says the collector holds the ceiling. It does not say what the collector does
to call setup time on the live box.

# BENCHMARKS-PA8

Measured on **134.119.214.215 ("215"), MySQL 8.0 in container pa-test-int on 127.0.0.1:33620**, 2026-09-22T12:02:58.165Z.

Nothing in this measurement touched 104.194.8.181. Every tenant schema and every
call row is synthetic.

## L1 — reporting fan-out across 83 tenant databases

| Figure | Value |
|---|---|
| Tenant databases | 83 |
| Calls per tenant | 12 |
| Tenants completed | 83 |
| Tenants failed | 0 |
| **Connection ceiling** | **2** |
| **Peak collector connections, measured on the server** | **1** |
| Peak collector connections, counted in process | 1 |
| Peak total connections on the server during the run | 8 |
| Samples taken | 44 |
| Whole collection | 721 ms |
| Per tenant | 8.7 ms |
| Fact rows written | 83 |
| Back-off events | 0 |

**Pass condition (pack L1):** a full cross-tenant report runs with no rise in
MySQL connection count beyond a stated ceiling. The stated ceiling is
2. The peak measured on the server was 1.

**The control that makes this meaningful:** the sampler saw at least one
collector connection while the run was in progress, so a peak of
1 is a measurement and not an empty query.

**What this does NOT say.** 215 is a much larger machine than 104.194.8.181,
the data is synthetic and small, and no call was being set up at the time. It
says the collector holds the ceiling. It does not say what the collector does
to call setup time on the live box.

# BENCHMARKS-PA8

Measured on **134.119.214.215 ("215"), MySQL 8.0 in container pa-test-int on 127.0.0.1:33620**, 2026-09-22T12:04:41.832Z.

Nothing in this measurement touched 104.194.8.181. Every tenant schema and every
call row is synthetic.

## L1 — reporting fan-out across 83 tenant databases

| Figure | Value |
|---|---|
| Tenant databases | 83 |
| Calls per tenant | 12 |
| Tenants completed | 83 |
| Tenants failed | 0 |
| **Connection ceiling** | **2** |
| **Peak collector connections, measured on the server** | **1** |
| Peak collector connections, counted in process | 1 |
| Peak total connections on the server during the run | 8 |
| Samples taken | 40 |
| Whole collection | 661 ms |
| Per tenant | 8.0 ms |
| Fact rows written | 83 |
| Back-off events | 0 |

**Pass condition (pack L1):** a full cross-tenant report runs with no rise in
MySQL connection count beyond a stated ceiling. The stated ceiling is
2. The peak measured on the server was 1.

**The control that makes this meaningful:** the sampler saw at least one
collector connection while the run was in progress, so a peak of
1 is a measurement and not an empty query.

**What this does NOT say.** 215 is a much larger machine than 104.194.8.181,
the data is synthetic and small, and no call was being set up at the time. It
says the collector holds the ceiling. It does not say what the collector does
to call setup time on the live box.

# BENCHMARKS-PA8

Measured on **134.119.214.215 ("215"), MySQL 8.0 in container pa-test-int on 127.0.0.1:33620**, 2026-09-22T14:43:09.285Z.

Nothing in this measurement touched 104.194.8.181. Every tenant schema and every
call row is synthetic.

## L1 — reporting fan-out across 83 tenant databases

| Figure | Value |
|---|---|
| Tenant databases | 83 |
| Calls per tenant | 12 |
| Tenants completed | 83 |
| Tenants failed | 0 |
| **Connection ceiling** | **2** |
| **Peak collector connections, measured on the server** | **1** |
| Peak collector connections, counted in process | 1 |
| Peak total connections on the server during the run | 5 |
| Samples taken | 36 |
| Whole collection | 572 ms |
| Per tenant | 6.9 ms |
| Fact rows written | 83 |
| Back-off events | 0 |

**Pass condition (pack L1):** a full cross-tenant report runs with no rise in
MySQL connection count beyond a stated ceiling. The stated ceiling is
2. The peak measured on the server was 1.

**The control that makes this meaningful:** the sampler saw at least one
collector connection while the run was in progress, so a peak of
1 is a measurement and not an empty query.

**What this does NOT say.** 215 is a much larger machine than 104.194.8.181,
the data is synthetic and small, and no call was being set up at the time. It
says the collector holds the ceiling. It does not say what the collector does
to call setup time on the live box.

# BENCHMARKS-PA8

Measured on **134.119.214.215 ("215"), MySQL 8.0 in container pa-test-int on 127.0.0.1:33620**, 2026-09-22T14:45:00.201Z.

Nothing in this measurement touched 104.194.8.181. Every tenant schema and every
call row is synthetic.

## L1 — reporting fan-out across 83 tenant databases

| Figure | Value |
|---|---|
| Tenant databases | 83 |
| Calls per tenant | 12 |
| Tenants completed | 83 |
| Tenants failed | 0 |
| **Connection ceiling** | **2** |
| **Peak collector connections, measured on the server** | **1** |
| Peak collector connections, counted in process | 1 |
| Peak total connections on the server during the run | 8 |
| Samples taken | 35 |
| Whole collection | 557 ms |
| Per tenant | 6.7 ms |
| Fact rows written | 83 |
| Back-off events | 0 |

**Pass condition (pack L1):** a full cross-tenant report runs with no rise in
MySQL connection count beyond a stated ceiling. The stated ceiling is
2. The peak measured on the server was 1.

**The control that makes this meaningful:** the sampler saw at least one
collector connection while the run was in progress, so a peak of
1 is a measurement and not an empty query.

**What this does NOT say.** 215 is a much larger machine than 104.194.8.181,
the data is synthetic and small, and no call was being set up at the time. It
says the collector holds the ceiling. It does not say what the collector does
to call setup time on the live box.

# BENCHMARKS-PA8

Measured on **134.119.214.215 ("215"), MySQL 8.0 in container pa-test-int on 127.0.0.1:33620**, 2026-09-22T14:49:45.697Z.

Nothing in this measurement touched 104.194.8.181. Every tenant schema and every
call row is synthetic.

## L1 — reporting fan-out across 83 tenant databases

| Figure | Value |
|---|---|
| Tenant databases | 83 |
| Calls per tenant | 12 |
| Tenants completed | 83 |
| Tenants failed | 0 |
| **Connection ceiling** | **2** |
| **Peak collector connections, measured on the server** | **1** |
| Peak collector connections, counted in process | 1 |
| Peak total connections on the server during the run | 8 |
| Samples taken | 40 |
| Whole collection | 640 ms |
| Per tenant | 7.7 ms |
| Fact rows written | 83 |
| Back-off events | 0 |

**Pass condition (pack L1):** a full cross-tenant report runs with no rise in
MySQL connection count beyond a stated ceiling. The stated ceiling is
2. The peak measured on the server was 1.

**The control that makes this meaningful:** the sampler saw at least one
collector connection while the run was in progress, so a peak of
1 is a measurement and not an empty query.

**What this does NOT say.** 215 is a much larger machine than 104.194.8.181,
the data is synthetic and small, and no call was being set up at the time. It
says the collector holds the ceiling. It does not say what the collector does
to call setup time on the live box.

# BENCHMARKS-PA8

Measured on **134.119.214.215 ("215"), MySQL 8.0 in container pa-test-int on 127.0.0.1:33620**, 2026-09-22T14:51:22.656Z.

Nothing in this measurement touched 104.194.8.181. Every tenant schema and every
call row is synthetic.

## L1 — reporting fan-out across 83 tenant databases

| Figure | Value |
|---|---|
| Tenant databases | 83 |
| Calls per tenant | 12 |
| Tenants completed | 83 |
| Tenants failed | 0 |
| **Connection ceiling** | **2** |
| **Peak collector connections, measured on the server** | **1** |
| Peak collector connections, counted in process | 1 |
| Peak total connections on the server during the run | 8 |
| Samples taken | 28 |
| Whole collection | 445 ms |
| Per tenant | 5.4 ms |
| Fact rows written | 83 |
| Back-off events | 0 |

**Pass condition (pack L1):** a full cross-tenant report runs with no rise in
MySQL connection count beyond a stated ceiling. The stated ceiling is
2. The peak measured on the server was 1.

**The control that makes this meaningful:** the sampler saw at least one
collector connection while the run was in progress, so a peak of
1 is a measurement and not an empty query.

**What this does NOT say.** 215 is a much larger machine than 104.194.8.181,
the data is synthetic and small, and no call was being set up at the time. It
says the collector holds the ceiling. It does not say what the collector does
to call setup time on the live box.
