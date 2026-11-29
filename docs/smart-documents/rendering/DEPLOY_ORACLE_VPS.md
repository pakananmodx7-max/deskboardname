# Rendering Service on an Oracle VPS — structure and installation guide

29 Nov 2569 · **prepared, NOT installed.** Nothing in this guide has been run on a real VPS. Code: [`services/render/`](../../../services/render).

The service turns the **same .docx a teacher downloads** into a PDF and one image per page, for the "ผลลัพธ์จริง (PDF)" tab of the Document Workspace. It uses LibreOffice. **It calls no LLM and has no database.**

> LibreOffice is not Microsoft Word. Its pages are a close preview; the page that counts is the file opened in Word (ADR-0016). The workspace says so under every render.

## 1. Separation from Hermes Agent

| | Hermes Agent | Rendering Service |
|---|---|---|
| Compose project | its own | `classn-render` |
| Docker network | its own | `render-internal` (no internet) + `render-public` (proxy only) |
| Linux user in the container | its own | `render` (uid 10001, no shell, no home) |
| Ports on the VPS | its own | 80 / 443 (Caddy) |
| Secrets | LLM keys, MCP | **none of them** — only the Supabase project URL and its *public* key |
| Data | conversations, tools | nothing is kept: every job is deleted when its response is sent |

If Hermes already uses ports 80/443 on the same VPS, do not run the bundled Caddy: point the existing reverse proxy at `render:8787` on `render-internal` instead (see §7).

## 2. What is in the box

| Requirement | Where |
|---|---|
| Docker for ARM64 (Ampere A1) and AMD64 | `Dockerfile` — `node:22-bookworm-slim` and Debian packages, all published for both architectures; `docker compose build` builds for the machine it runs on |
| LibreOffice headless | `libreoffice-writer-nogui`, started per job with its own profile |
| HarfBuzz | LibreOffice shapes Thai text with its bundled HarfBuzz; `libharfbuzz-bin` adds `hb-shape` / `hb-view` for diagnosing a font |
| Font configuration | `fontconfig/fonts.conf` reads only `/fonts`, mounted read-only from `services/render/fonts`. **No font is in the image or in the repository.** No alias to a substitute |
| Authenticated render API | `src/auth.mjs` — `supabase` (the signed-in user's token is checked with Supabase Auth) or `token` (server-to-server) |
| Job queue | `src/app.mjs` — `RENDER_CONCURRENCY` jobs at a time, `RENDER_MAX_QUEUE` waiting, then `503 queue_full` with `Retry-After` |
| Timeout | `RENDER_TIMEOUT_MS` per job; the converter's whole process group is killed |
| Resource limits | `docker-compose.yml` — 2 CPUs, 2 GB RAM, 256 processes, 768 MB work area, 60 pages, 20 MB upload |
| Temporary file isolation | every job gets its own directory (0700) on a tmpfs, with its own LibreOffice profile |
| Deletion after processing | the job directory is removed in `finally`; the tmpfs is memory, so nothing survives a restart either |
| Dangerous files | `src/validate-docx.mjs` — refuses non-zip, zip bombs, macros, OLE/ActiveX, executables, embedded documents |
| External resources | linked images / templates / sub-documents are refused before conversion; the LibreOffice profile disables macros and link updates; **the container has no route to the internet** |
| PDF preview integration | `fidelity/rendering/http-renderer.ts` + the workspace tab: page images, renderer name, font substitution warning, stale notice, PDF download |
| Health check | `GET /health` (also the container's `HEALTHCHECK`) |
| Error handling | every failure is a code + a Thai message safe to show; no path or stack trace leaves the service |

## 3. Before you start

1. An Oracle Cloud VM (Ampere A1 recommended: 2 OCPU / 12 GB is ample) with Ubuntu 22.04+ or Oracle Linux 9, Docker Engine and the Compose plugin.
2. A host name for the service (e.g. `render.your-domain`) with an **A record** to the VM's public IP.
3. Ports **80 and 443** open in **both** places: the VCN security list / network security group, and the VM's own firewall (`iptables`/`firewalld` — Oracle images block them by default).
4. The four TH SarabunPSK font files, obtained from a source the school may use.
5. The Supabase project URL and its **publishable (public) key**. Never the service-role key.

## 4. Install

```bash
git clone --branch feature/universal-smart-documents https://github.com/pakananmodx7-max/deskboardname.git
```

```bash
cd deskboardname/services/render
```

```bash
cp .env.example .env
```

Edit `.env`: `RENDER_DOMAIN`, `RENDER_AUTH=supabase`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `RENDER_ALLOWED_ORIGINS` (the exact origin of the Class N web app, e.g. `https://your-class-n-domain`).

Copy the font files into `fonts/` (see [`fonts/README.md`](../../../services/render/fonts/README.md)), then:

```bash
docker compose up -d --build
```

## 5. Check it

```bash
docker compose ps
```

Both services must be `healthy` / `running`.

```bash
docker compose exec render fc-match "TH SarabunPSK"
```

Must name a TH SarabunPSK file.

```bash
curl -s https://render.your-domain/health
```

Expected: `{"ok":true,…,"fontsReady":true,"missingFonts":[]}`. `fontsReady:false` means the fonts are not in `fonts/`.

```bash
docker compose exec render node -e "fetch('https://example.com').then(()=>console.log('REACHABLE — wrong'),()=>console.log('no internet — correct'))"
```

Must print `no internet — correct`.

An unauthenticated render must be refused:

```bash
curl -s -o /dev/null -w "%{http_code}\n" -X POST https://render.your-domain/render
```

Expected: `401`.

## 6. Connect Class N

Set on the web app's build (Vercel project settings), then redeploy:

| Variable | Value |
|---|---|
| `VITE_RENDER_SERVICE_URL` | `https://render.your-domain` |

The browser sends the signed-in user's Supabase access token; the service asks Supabase Auth whose it is. **No secret is placed in the browser build.** Demo Mode (every Vercel Preview) has no session, so a hosted service answers 401 there and the tab offers the Word download — Preview keeps working exactly as today.

## 7. Operating it

| Task | How |
|---|---|
| Logs (one JSON line per job: size, pages, time — never content or file names) | `docker compose logs -f render` |
| Update | `git pull` then `docker compose up -d --build` |
| Stop | `docker compose down` |
| Remove completely | `docker compose down -v --rmi local`, delete the folder, remove the DNS record |
| Behind an existing reverse proxy | delete the `proxy` service; attach the existing proxy's container to `render-internal`; proxy `/health` and `/render` to `render:8787`; keep a 25 MB body limit and a 90 s response timeout |
| More throughput | raise `RENDER_CONCURRENCY` (each job needs about 1 CPU and 700 MB) and `cpus` / `mem_limit` with it |

## 8. Limits and honest warnings

1. **Not built on ARM64 by us.** The image was not built in the development sandbox at all (its build containers have no route to the Debian mirrors). The first `docker compose build` on the VPS is the real test; §5 is the smoke test.
2. **The service itself was run** outside Docker (same code, LibreOffice 24.2 on x86-64): real conversions, font check, deletion of the job directory, refusal of a non-docx file, plus 17 automated tests of the request handling.
3. Debian bookworm ships LibreOffice 7.4. It does not justify `thaiDistribute` text (neither does 24.2); the layouts now use `both`, which it does.
4. Documents with OLE objects, embedded spreadsheets or linked pictures are refused by design. An imported school template that contains them cannot be previewed by the service (it can still be exported to Word).
5. Rate limiting per user is not implemented; the queue bounds the load. Add a limit at the reverse proxy if the service is exposed to many users.
6. `RENDER_AUTH=token` is for server-to-server callers and tests. Never put that token in a browser build.
