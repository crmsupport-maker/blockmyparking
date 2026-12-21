# GitHub Setup

Repository: `https://github.com/crmsupport-maker/blockmyparking`
Default branch: `main`. You are a **collaborator** (not the owner), so you need the *Write* role to push.

---

## 1. Access you need

| Capability | Required GitHub role |
| --- | --- |
| Clone / read | Read |
| Push commits to `main` | **Write** |
| Change repo settings, collaborators, branch protection | Admin (owner) |

You already pushed successfully as a collaborator, so Write access is in place. If a future push is
rejected with `403`, ask the repository owner to grant Write access.

---

## 2. Authentication

```bash
# GitHub CLI (recommended)
gh auth login           # choose GitHub.com → HTTPS → login with browser
gh auth status

# Or a personal access token for HTTPS pushes
git config --global credential.helper manager
```

Never put a token in the remote URL (`https://token@github.com/...`) or commit it.

---

## 3. Important: this remote is a SHA-256 repository

`git ls-remote` against this repository advertises `object-format=sha256`. Git supports SHA-256
repositories, but a local clone/repo must use the same object format. A fresh `git clone` of the
remote does this automatically. If you initialise a folder yourself, use:

```bash
git init --object-format=sha256 -b main
git remote add origin https://github.com/crmsupport-maker/blockmyparking.git
```

If you see `fatal: the receiving end does not support this repository's hash algorithm`, your
local repo is SHA-1. Re-create the local repository with `--object-format=sha256` (the working
tree is untouched) and push again. This happened once during deployment and was resolved this way.

Verify at any time:

```bash
git rev-parse --show-object-format        # must print sha256
git ls-remote origin                      # remote HEAD / refs
```

---

## 4. Day-to-day workflow

```bash
git status -sb
git add -A -- . ':!logo.png'              # stage project files
git commit -m "feat: short descriptive message"
git push origin main
```

`logo.png` in the repo root is the source of the official mark copied to
`public/ratna-logo.png`; keep it out of commits unless you intend to publish it.

Never stage:

- `.env.local`, `functions/.env.local`, `.env.*.local`
- `functions/lib/`, `dist/`, `node_modules/`
- service-account JSON, `*.pem`, `*.key`
- emulator logs / data

They are already covered by `.gitignore` and `functions/.gitignore`.

---

## 5. Branch protection (repo owner)

Recommended for `main` once the team grows: require pull requests, require the `typecheck`/`test`
CI jobs, and restrict force pushes. As a collaborator you may not be able to change this.

---

## 6. What to do when Vercel does not auto-deploy

Vercel only auto-deploys when the Vercel project is connected to this Git repository:

1. Vercel → Project `blockmyparking` → **Settings → Git** → connect `crmsupport-maker/blockmyparking`.
2. Set **Production Branch** to `main`.
3. In GitHub → Settings → Applications → Vercel, make sure the app has access to the repo.

Alternatively deploy from the CLI (used successfully here):

```bash
vercel login
vercel link --project blockmyparking --scope patelhet0507s-projects
vercel --prod --yes
```

See [VERCEL_DEPLOYMENT.md](VERCEL_DEPLOYMENT.md).
