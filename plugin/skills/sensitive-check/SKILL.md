---
name: sensitive-check
description: "Checks one project, or every project Kodo tracks, for private and sensitive information that was committed or saved: API keys, tokens, passwords, private keys, .env and database files, card and bank numbers, email addresses, phone numbers and paths with someone's user name. Covers the current files, the whole git history and ignored files on disk, and puts each thing to fix on Kodo's board without the value. Use when the user asks to check for secrets, leaks, credentials, personal, private or sensitive info, before making a repository public, after a secret may have leaked, or when kodo:practices or kodo:security-check calls for it."
---

# Sensitive information check

Follow the `kodo` skill alongside this one. The check only reads. Fixes come after the user has seen the results.

**Never repeat a value you find**, in chat, a ticket, a note, a file or a commit. Say what kind it is and where. The
script leaves values out for the same reason, so don't print the lines it points to either. To judge a hit, show its
line with anything long masked: `sed -n '12p' config.ts | sed -E 's/[A-Za-z0-9+/_@.-]{10,}/…/g'`.

## 1. Pick the projects

One project: the folder you're in (`project_for_folder`). "All projects": `list_projects`, then every repo in each
one. A repo that belongs to several projects is checked once.

For each repo, find out whether it's public: `gh repo view --json visibility --jq .visibility`. If `gh` can't tell,
say it's unknown. Public repos come first, and anything found in one counts as leaked.

## 2. Run it

From the repo's folder:

```sh
node "${CLAUDE_PLUGIN_ROOT}/skills/practices/templates/check-sensitive.mjs" --history --saved
```

It reports three groups:

- **In the files git has, or would add**: still there now.
- **In the history only**: deleted since, but anyone with the repository can still read it. This needs a full clone,
  and the script says so if it's a shallow one.
- **Saved on this computer and ignored by git**: an `.env` here is normal. Look at the others: logs, exports, database
  copies, and above all build output (`dist`, `.next`), because what's in it gets published. Other checkouts inside the
  folder (`.claude/worktrees`) are left out.

If `gitleaks` is installed, also run `gitleaks git --redact` and `gitleaks dir --redact`. It knows more providers.

## 3. Read each hit

The script finds patterns, so some hits are harmless. Open the place and decide:

- **Real secret**: it works, or once did. Don't test it against the provider.
- **Real personal information**: it belongs to a person who didn't choose to publish it there.
- **Public on purpose**: a contact address on a site, a package author, a browser key that the provider means to be
  public. For a browser key, check that it's restricted to the site's domain.
- **Made up**: test data.

Then look where patterns don't reach: names, postal addresses, ID numbers and dates of birth in seeds, fixtures, CSV or
JSON exports; documents and screenshots; and photos that still hold their location
(`exiftool -gpslatitude -r -if '$gpslatitude' .`, if it's installed). Say what you didn't check.

## 4. Put it on the board

- One ticket per real secret, priority high, with `needs_you` set, since only the user can replace it at the provider.
  The title names the kind and the provider ("Replace the Stripe key in old commits"). The body has the file, the
  commit, whether the repo is public, and the steps below.
- One ticket per repo for personal information, listing the places.
- Nothing for what's harmless. Offer to add those to `sensitive-allow.json` with a reason, so the next run is quiet.
- Several projects at once: each ticket goes in its own project.

Report in chat, worst first: real secrets in public repos, then other real secrets, then personal information. Include
the projects that came out clean. For each finding, say what the user has to do.

## 5. Fix, when the user says so

1. **Replace the secret at the provider.** This comes first and only the user can do it. Once it was pushed, deleting
   the line changes nothing, because copies exist.
2. **Take it out of the files.** Read it from the environment, add the name to `.env.example`, put the file in
   `.gitignore` and `git rm --cached` it.
3. **The history** is the user's decision, per repo. Rewriting it (`git filter-repo`) changes every commit after that
   point, needs a force push, and breaks other clones and open pull requests. GitHub can keep serving the old commits
   until its support clears them. For a replaced secret it's usually not worth it. For personal information it's the
   only way to remove it. Never rewrite or force-push without a yes for that repo.
4. **Keep it out.** If the repo doesn't have the check in its pre-push hook, offer it (`kodo:practices`, section A).
5. Run the check again, add a note to the ticket with what changed, and move it when the user confirms the secret is
   replaced.
