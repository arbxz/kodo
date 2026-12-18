# Security review, process by process (<date>)

Reviewed `<branch or version>` against OWASP ASVS 5.0 level 2, the OWASP cheat sheets and NIST SP 800-63B-4.
`<audit command>` found <result>. <Secrets scan result>.

Severity:
- **High**: fix before launch.
- **Medium**: fix soon after launch, or before the change that triggers it.
- **Low**: hardening.

## Summary

| # | Severity | Process | Finding | Kodo |
|---|---|---|---|---|
| 1 | High | … | … | KEY-n |

## 1. <Process>

**Good**
- What was checked and holds, with the mechanism (so a reader can trust it was verified).

**Issues**
- **(n) Short name.** What's wrong and why it matters, in one or two sentences. Fix: the change, and the
  standard it follows.

(One section per process. "No issues." when there are none.)

## Not covered

- What this review didn't look at, and why.

## Suggested order

1. Before launch: …
2. With <planned infrastructure change>: …
3. Soon after launch: …
4. Small fixes: …

## Fixed on `<branch>`

(Added when the fixes land: each finding number, what changed, and the test that covers it.)
