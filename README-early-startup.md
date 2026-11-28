# Existing-session startup overlap

`admin-early-startup.js` runs in the head, after configuration, session storage,
direct transport and diagnostics, before the blocking stylesheet and main app.
It overlaps one authenticated order snapshot request with document/assets loading.
The main app consumes the same response and request ID once. Server authorization,
full snapshot validation and current-session/mutation checks remain authoritative.

The module uses the existing session adapter, including fixed expiry and explicit
logout. OAuth callbacks, forced login, offline/background pages, compatibility
mode and pending business operations skip early reading. Identity or mutation
changes discard the response. Cross-tab session changes and navigation abort the
request. A failed early read goes through normal recovery, without another
simultaneous read. Its original 20-second budget is not restarted at consumption.
Unconsumed responses expire after that budget and are never persisted by this
module. Later polling and refreshes remain ordinary fresh requests.

Diagnostics start the same startup flow before this request, anchored at page
navigation, and the initializer reuses it. Complete-screen timing continues to
include downloads, session validation, full data validation and painting.

Validation commands (from this repository):

```sh
node --test test_admin_early_startup.mjs test_admin_static_assets.mjs
node --import ./test-source-loader.mjs test_admin_persistent_session.mjs
node --import ./test-source-loader.mjs test_admin_production_startup.mjs
node --import ./test-source-loader.mjs test_admin_direct_response.mjs
```

The companion workspace verification runner also runs the durable-create fixtures
against the unchanged production backend. Local Chrome comparison with identical
synthetic data, a 1,000 ms stylesheet delay and a 2,000 ms API delay measured 3.24 s
before and 2.22 s after. This tests overlap, not production iPhone/network latency.
The first read started at approximately 1,172 ms versus 164 ms after the local
server received the document request; later normal polling is excluded.

This candidate changes frontend loading only. Roll back by restoring the previous
frontend commit `2d69ed6da80b0adea8b6e496b909941f268d5833`. Retain its content-hashed
JS/CSS assets for cached pages. No Apps Script version, datastore migration or
business writes are needed for this change.
