# Decision notices and account-link reliability

Application approval/rejection is committed independently of email delivery. The coordinator dashboard and authenticated applicant status are authoritative; an email is only a notification.

- **Pending**: durable intent, not sent; **deferred**: review saved but notification capacity was full, and a retry can queue it once space becomes available.
- **Sending**: one worker holds a short, unique lease and has not yet durably confirmed the outcome. A crashed or stale lease becomes **uncertain**, not automatically retryable.
- **Accepted by mail provider** (stored as `sent`): provider acceptance was durably recorded. It is not an inbox-delivery or read receipt.
- **Failed**: the provider clearly rejected the request or a pre-send lookup failed. **Uncertain**: timeouts, provider faults, duplicate responses, unreadable acceptance, or an uncommitted acceptance record may mean the message was sent. Before an uncertain retry, check transactional provider records, then explicitly acknowledge duplicate risk; provider idempotency lasts for a bounded period, not indefinitely.
- **Obsolete/exhausted**: stale or unrecoverable notices do not block application reviews. The current application/role remains authoritative. Recent records are bounded and pruned on decision-queue activity; there is no claim of indefinite notification history.

Authenticated application submissions have per-workspace/client and per-account/client throttles. Up to 100 current pending applications are permitted; unreviewed requests expire after 30 days. Completed non-member decisions are retained until a later application mutation prunes those older than 90 days or outside the latest 500; active approved members retain their decision records. This is application data retention, not an independent audit archive or guarantee of deletion from backups.

Verification and password-reset tokens remain hashed, short-lived, and one-time. A definitive mail rejection invalidates the undelivered token; an ambiguous transport response keeps it valid through its original expiry because a link may already have arrived. The user can request another bounded link while recovery remains safely rate limited. No provider inbox status is invented.

Operators should verify actual provider logs and delivery states separately from API acceptance, configure sender health monitoring, and periodically review deferred/uncertain notices. No scheduler, external account configuration, production credential changes, or mail sends are included in these source changes.
