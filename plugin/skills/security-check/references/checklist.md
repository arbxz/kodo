# Checklist, process by process

Each item: what good looks like, and the usual fix when it's missing. Source in brackets (ASVS 5.0 or NIST
SP 800-63B-4 section) where there is one.

## Sign-up

- Passwords hashed with Argon2id (or scrypt/bcrypt at current cost). Never a fast hash.
- New passwords:
  - 15+ characters for accounts without a second factor, 8+ with one [NIST 3.1.1.2]
  - at least 64 allowed, checked exactly as typed, no trimming
  - no composition rules, no forced rotation, no hints or security questions [NIST, ASVS 6.2.5, 6.2.10, 6.4.2]
  - paste and password managers allowed [ASVS 6.2.7]
  - checked against common and breached passwords [ASVS 6.2.4, 6.2.12, NIST SHALL]. Have I Been Pwned's range API
    sends only a 5-character SHA-1 prefix; fail open on timeout; on in production only.
  - checked against context words: the site and brand names, "password", the person's name and email name
    [ASVS 6.2.11]
  - applied everywhere a password is set: sign-up, change, reset, invite acceptance, the admin seed
- Accounts start with the lowest role. No role chosen at sign-up.
- Rate limited per IP. Bot protection (for example Cloudflare Turnstile, verified on the server) on sign-up and
  other open forms.
- Email confirmation: a random, single-use, hashed, expiring link. Gate trust-dependent actions on it (ordering,
  applying, posting), in the API as well as the page.
- Whether "this email already exists" leaks accounts. Usual answer: accept it with a rate limit, or always say
  "check your email" and email the existing owner.

## Login

- The same message and similar timing for an unknown email and a wrong password: check a dummy hash when no
  account matches.
- "Account disabled" only after the right password.
- Limits per IP and email and per account, under NIST's 100 failed attempts [NIST 3.2.2]. Written down
  [ASVS 6.1.1], and check that an attacker can't use them to lock real users out.
- No default accounts [ASVS 6.3.2]. The production seed refuses blank or short admin passwords and never prints them.
- A new server-generated session on every login, and the browser's previous session ended [ASVS 7.2.4].

## Two-step login

- Required for admins at least [ASVS 6.3.3, NIST AAL2]. Optional for others, and encouraged for anyone handling
  money.
- TOTP per RFC 6238. Secrets from a CSPRNG and encrypted at rest with a key kept outside the database and its
  backups. Each code accepted once: store the last time step and refuse it or earlier, with a guarded update
  [ASVS 6.5.1, 6.5.5].
- A short-lived login ticket between the password and the code, with a cap on tries. No session until the code
  is checked.
- Recovery codes: about ten, shown once, stored with Argon2 and a salt (they're short secrets) [ASVS 6.5.2], and
  each works once.
- The password asked again to set it up, turn it off or make new codes [ASVS 7.5.1].
- Emails when it's turned on or off, and when a recovery code is used.
- **No path logs an account with MFA straight in**: password reset, invite acceptance, email links, "magic"
  logins [ASVS 6.4.3].
- A phishing-resistant option (passkeys / WebAuthn) is offered at AAL2 [NIST]. TOTP isn't phishing-resistant.
- A procedure for a lost phone and lost codes: a super-admin reset with an identity check, audited and emailed
  [ASVS 6.4.4].

## Sessions

- An opaque random token of 128+ bits, stored hashed, checked on the server [ASVS 7.2.1–7.2.3].
- Cookie [NIST 5.1.1, ASVS 3.3]:
  - Secure, HttpOnly, SameSite=Lax or Strict, `Path=/`
  - `__Host-` prefix when host-only; `__Secure-` if it must cover subdomains (a shared account across sites)
  - plain HTTP dev servers can't use the prefix, so pick the name from the "secure cookies" setting
- Lifetimes, written down [ASVS 7.1.1, 7.3; NIST]:
  - AAL1: about 30 days overall
  - AAL2 (admins): 24 hours overall, 1 hour idle
  - extend on use, never past the overall limit
  - a role change applies the new limits at once
- Ended:
  - on logout, done with a POST
  - on a password change or reset, on MFA changes, and when an account is disabled or deleted [ASVS 7.4.1–7.4.3]
- Role and memberships re-read on every request, not cached in the token.
- People can list their sessions and end any or all of them [ASVS 7.5.2]. Admins can end a user's sessions without
  disabling them [ASVS 7.4.5].
- A login from a new device or browser is emailed to the owner.

## Password reset and change

- The reset request doesn't reveal whether the email exists. Rate limited per email and per IP.
- The token is random, hashed, single use and short-lived (about an hour). Using it ends the other links and all
  sessions.
- A change needs the current password. Every change or reset emails the owner, with a link to reset in case it
  wasn't them.
- The page after a reset says what happened. An account with MFA logs in again with the code.
- Links built from the configured app URL, never from the request's Host header (reset poisoning).

## Invites

- Random, hashed, expiring, single use, claimed in the same transaction that uses it (no double use).
- An existing account must enter its password. A disabled account can't accept. An account with MFA finishes at
  the login page.
- Only the right role can invite each role, and plan or seat limits are checked under a lock.
- Tokens kept out of access logs, wherever they travel in a URL.

## Roles and permissions

- Denied by default: every route under a tenant (`/shops/:id`, `/teams/:id`) checks membership, and owner-only
  routes check the role [ASVS 8.2.1].
- Every sub-record query is scoped to its tenant: `where id = ? and shop_id = ?` [ASVS 8.2.2, IDOR/BOLA]. Check
  products, images, orders, reviews, invites and members one by one.
- **Admin bypasses:** admins allowed into tenant routes for support shouldn't silently get the owner's powers
  (payout or payment details, team). Limit those to the owner and the top admin, and notify the owner of any
  admin edit.
- Sub-admins can't manage other admins. Settings and jobs are for the top admin only.
- Enforced on the server, never only in the UI [ASVS 8.3.1]. Tested with 403s per role.
- Written down as one permissions table by role [ASVS 8.1.1].

## Uploads

- A size limit before the body is read. The type detected from the content, not the name or the browser's claim.
  A pixel limit against decompression bombs.
- Re-encoded (for example to WebP), which drops metadata, EXIF/GPS and anything embedded. No SVG unless sanitized.
- Random storage names, never the user's file name.
- Rate limited, with a cap on concurrent processing. Ownership checked before storing.
- Private files (ID documents, application evidence) in a private bucket with signed URLs; public ones at
  unguessable URLs.

## Search and listings

- Parameterized queries everywhere, and `LIKE` wildcards escaped. Any raw SQL is fixed text, never user input.
- Page sizes capped. Visibility rules (hidden, suspended, lapsed) in one shared helper, used by every public query.

## Money: cart, checkout, orders, payment and payout details

- Prices, fees and totals worked out on the server from the database; the client sends only ids and choices.
- The delivery and payment choices re-checked against what the seller accepts.
- Stock reserved in a transaction, with tests that race concurrent checkouts.
- Orders scoped to their buyer and seller.
- **Changes to payment or payout details** (bank account, mobile money number, payout email):
  - emailed to the owner and the top admin, with old and new values
  - the password asked again
  - optionally a 24-hour hold, or a "details changed recently" warning to buyers
- Nothing for sale published until the seller can actually take payment.

## User content: reviews, reports, messages, profiles

- Rendered with the framework's escaping. Any raw HTML is escaped (`<` in JSON-LD) or sanitized.
- Links limited to `http(s)`, so `javascript:` URLs are refused.
- Reviews only from real customers. Reports and messages rate limited.

## Emails

- Plain text, or HTML with every inserted value escaped. The mail library encodes headers, so user text in
  subjects can't inject headers.
- Links from the configured app URL.
- SPF, DKIM and DMARC set up for the sending domain before launch: start with DMARC `p=none` and reports, then
  `p=quarantine`.
- Security emails exist: password changed, MFA on or off, recovery code used, new device, account disabled with
  the reason and how to appeal, re-enabled.

## Admin actions and the audit log

- Every admin change to users, shops, products and money is written to the audit log with the actor, the target
  and the reason.
- Disabling an account:
  - ends its sessions and emails the reason
  - takes down what it owns (shops, listings), so a ban takes effect
  - re-enabling the account doesn't bring those back on its own
- Later: a copy of the audit log off the main database.

## Account deletion and privacy

- Deletion anonymises or removes personal data, ends sessions, and removes tokens, codes and confirmation links.
  It keeps what others legally need (orders), as the privacy policy says.
- Admins and team members can't delete themselves into a broken state.
- Only essential cookies, unless there's consent.

## Web layer

- Every state change uses POST/PUT/PATCH/DELETE. GET loaders change nothing that matters [ASVS 3.5.3].
- CSRF: SameSite cookies plus an Origin check on unsafe API calls. The server-side web app passes the browser's
  Origin on. `Sec-Fetch-Site` is an extra check.
- Redirect targets checked: relative only, refusing `//`, `/\` and control characters.
- Headers:
  - HSTS, `nosniff`, `X-Frame-Options: DENY` / `frame-ancestors 'none'`, Referrer-Policy, Permissions-Policy
  - a CSP that restricts scripts: nonce-based for SSR frameworks, rolled out with `Report-Only` first
- Body size limits on everything: small for JSON, larger only for uploads. Set them in the app and in the
  reverse proxy.
- No CORS headers unless needed, and never `*` with credentials.

## Hosting, secrets and backups

- Only the reverse proxy is reachable; the database and API stay on the internal network. Containers don't run as
  root. Logs rotate.
- Production refuses to start on development defaults (URLs, storage, mail, encryption keys).
- No secrets or personal data in the repository or its history (`kodo:sensitive-check`). Any that were pushed have been
  replaced.
- Secrets only in an env file with `chmod 600`, with copies of encryption keys in a password manager, never in
  backups.
- **Rate limits behind a CDN or proxy**: the app must read the real client IP from a trusted header (for example
  `CF-Connecting-IP` with Caddy `trusted_proxies` set to the CDN's ranges), and the origin should only accept the
  CDN's ranges. Otherwise every visitor shares one limit.
- In-memory rate limits reset on deploy. That's fine on one server; use a shared store when there are several.
- Backups:
  - checked to be complete
  - owner-only permissions
  - encrypted before going off-site (for example `rclone crypt` or `age`)
  - a restore rehearsed after the first deploy and then monthly
- The server:
  - SSH keys only (`PasswordAuthentication no`, `PermitRootLogin no`)
  - a firewall allowing 22 (ideally your IP only), 80 and 443
  - `unattended-upgrades`, provider snapshots
  - images rebuilt monthly for base-image patches

## Logs

- No tokens, passwords, codes or full personal data in logs. Redact URLs that carry tokens (invites, resets,
  confirmations). Check both the API's and the web server's access logs.
- Security events (logins, MFA changes, admin actions) are recorded somewhere you can read them.

## Dependencies

- An audit with no known vulnerabilities in production dependencies. Lock files committed. Dependabot or similar
  turned on.
