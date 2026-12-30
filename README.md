# Ride Along

Most websites quietly load services from other companies when someone opens them, and some of those services can watch what visitors do. Ride Along reads a homepage's HTML and shows which outside services ride along, grouped into services that can watch visitors, known outside services, and other outside hosts.

On the static page in this repository, you pick a built in sample homepage or paste homepage HTML, and the analysis runs in your browser. Live website fetching is turned off on the static page.

Built by [ISU Studio](https://intergalacticunlimited.com/studio/).

## What is in this repository

* `public/`: the static page (`index.html`, `app.js`, `analyze.js`, styles, and `_headers`).
* `server/local.mjs`: a local Node.js server that serves `public/` and answers `GET /api/check?site=` by fetching a homepage on the server side, with guards against requests to private addresses.
* `worker/index.js`, `worker/fetch_check.js`: the Cloudflare Worker source with the same `/api/check` endpoint.
* `wrangler.toml`: Worker configuration with no secrets.
* `test/`: offline tests.

## Run the page locally

No install is needed. From the repository root:

```bash
node server/local.mjs
```

Then open http://127.0.0.1:8787/ in a browser. Set `PORT` to use another port.

You can also open the page as static files with `python3 -m http.server 8080 --directory public`.

## Run the tests

Needs Node.js 20 or newer. There are no package dependencies.

```bash
npm test
```

This runs `node --test test/*.test.mjs`. `node test/render_check.mjs` is an optional headless Chrome render check; set `CHROME` to your Chrome binary.

## Worker status

The Worker in `worker/` is source only and is not deployed from this repository.

### Environment variables

| Name | Purpose |
|---|---|
| `MINDCASE_API_KEY` | Optional. When set as a Worker secret or local environment variable, `/api/check` adds a Mindcase tech stack lookup for the site. When unset, no Mindcase lookup runs. |

No values are included here. Never commit a `.dev.vars` or `.env` file.
