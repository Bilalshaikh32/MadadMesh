# Pilot privacy and data-retention operations

## Participant replacement

Provider/rider entity records are intentionally not transferable. A coordinator must resolve any active allocations or missions before revoking access. Revocation retires the old entity and cancels every remaining invitation for it. The historical account's allocations, missions and provider verification stay in coordinator history. For a replacement, create a fresh entity, issue a new private invitation, and perform the applicable representative/provider review, safety declaration and actual stock count. Never copy verification or historical operational records to the replacement entity. Existing legacy memberships remain usable; a legacy orphan with historical records or verification cannot be invited.

## Bounded retention maintenance

The existing `POST /api/network/maintenance` endpoint accepts the private `X-MadadMesh-Maintenance-Token` matching the server-only `NETWORK_MAINTENANCE_TOKEN`. The response counts workspaces checked/updated, stale location fixes removed, donation intentions removed, and CAS conflicts. No contact details or coordinates are returned. Each call handles at most 50 eligible workspaces; repeat while candidates remain rather than processing an unbounded batch. A failed CAS is not counted as deleted; retry on a later call. Normal successful mutations also prune expired coordinates and donation intentions.

For production retention, configure a restricted infrastructure scheduler to invoke this route approximately every minute, with the secret injected from a managed secret store, not in source, query strings, client-side code, logs or public automation links. Monitor errors, conflicts and unexpected backlog; alert a coordinator when maintenance fails. Without a working scheduler, dormant data can remain in storage even after the UI hides it. No scheduler or production credential is created by this source change.

Coordinates are eligible for deletion 90 seconds after the earliest capture/receipt timestamp, or immediately when sharing is no longer authorized. Expired donation intention records, including contacts, are removed after 30 days. This is deletion from the current database snapshot, not a claim that historical database backups are also purged: configure retention, access control and disposal independently with the storage administrator. Do not keep private copies or export raw contacts/coordinates for diagnostics.
