# Lessons from real reviews

Mistakes found in arbxz projects. Check for each one specifically, because they look fine endpoint by endpoint.

## Flows that skip a step

- **A password reset logged the account straight in**, past two-step login. Fix: after a reset, an account with
  MFA logs in again with its code. The same applies to any email link that signs people in.
- **Accepting an invite logged an existing account straight in**, past two-step login too. Fix: the same as for
  resets.
- **A disabled account could still accept an invite.** The session it got didn't work, but the invite was used up,
  the role was raised and the membership added. Fix: refuse disabled accounts before changing anything.
- **Disabling a seller left their shop online.** The ban didn't take effect where it mattered. Fix: disabling an
  owner suspends what they own, in the same transaction, and re-enabling doesn't undo it.

## Admin powers

- **Sub-admins passed every "owner only" check** because admin access to tenant routes skipped the role check.
  So any sub-admin could change a shop's payment instructions (redirecting buyers' money) or invite themselves
  onto the team (seeing buyers' addresses). Fix: owner-only routes are for the owner and the super admin, and
  admin edits are emailed to the owner.
- **Payment details could change silently.** Buyers paid shops directly using text in the shop profile. Whoever
  could edit it could redirect money. Fix: every change is emailed to the owners and the super admin with old and
  new values.

## Infrastructure that changes the rules

- **A CDN proxy would have broken every IP rate limit.** The app trusted the last `X-Forwarded-For` entry, which
  becomes the CDN's edge address once the proxy is on. Fix: trusted proxies and a real-IP header set together with
  the proxy, and the origin firewalled to the CDN's ranges.
- **`__Host-` cookies need Secure**, so plain-HTTP dev servers can't use them. Fix: choose the cookie name from
  the "secure cookies" setting. A cookie shared across subdomains can't be `__Host-`, so use `__Secure-`.
- **A production-only setting broke the CI image check.** A new required env var (an encryption key) has to be
  added to every place that starts the production image: CI, the env template and the README.

## Small things that add up

- **Unknown emails answered faster than wrong passwords**, which revealed which emails have accounts. Fix: check a
  dummy hash.
- **Recovery codes stored with plain SHA-256.** They're short (about 59 bits), so they need Argon2 like passwords.
- **Invite tokens in a GET URL ended up in access logs.** Fix: redact the path in the logger.
- **Only uploads had a body size limit.** Fix: a small limit for JSON and a larger one for multipart, in the app
  and in the reverse proxy.
- **Products for sale could be published before the seller had any way to be paid**, so buyers filled carts they
  could never check out. That isn't a security bug, but the browser tests found it; run them during a review.
- **Sign-up rate limits count failed attempts too**, which is right. Browser tests that register many accounts
  from one IP need to account for it: reuse seeded accounts, and edit them in the test database where needed.

## Testing the fixes

- Browser tests with the production rules on (for example MFA required for admins). The seeded admin sets up MFA
  once in a setup project, and the other tests reuse that saved session.
- TOTP in tests: compute the code in the test (a small HMAC-SHA1 helper). Use the next time step (+1) for a second
  login, because each code works once.
- Check refusals in the API (`403`, `422`, `413`) as well as in the page.
- Check security emails through the local mail catcher (Mailpit): subject, and the key text such as the reason or
  the old and new values.
- Run checks that call outside services (breach lookups) once by hand against the real service, and say so.
