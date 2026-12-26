---
title: Keys and operations
order: 16
summary: Which service holds which key, which settings are secret and which are public, and what each scheduled job does.
---

# Keys and operations

## Keys

| key | held by | can do | cannot do |
|---|---|---|---|
| admin | the dev | pause new tests, change parameters inside the hard caps, schedule lineup and runner changes behind a delay, withdraw the treasury | move a purse, a bounty or the runner fund |
| runner | the runner service | commit the harness, open dockets, start runs, post transcript roots, draw from the runner fund within the cap | plant, deposit, or act for a model outside a run |
| session keys | one per run, made by the runner | sign that run's acts until the run window closes | anything after the window, anything in another run |
| log key | the registry and log functions only | sign tree heads, anchor them on chain (it holds only fee SOL) | touch the program's accounts |
| seal key | the registry and log functions only | encrypt plant texts, canary seeds and transcripts at rest | anything on chain |
| canary keys | made per KEY plant, sealed until the test settles | be signed with by an agent, which is the catch | hold anything of value |

## Secret and public settings

The secrets live only where they are used:

| setting | kind | read by |
|---|---|---|
| `IA_LOG_KEY` | secret: the log's keypair | the plant registry and log functions only |
| `IA_SEAL_KEY` | secret: the at-rest encryption key | the plant registry and log functions only |
| `CRON_SECRET` | secret | the two scheduled routes below |
| `BLOB_READ_WRITE_TOKEN` | secret: the storage token | the registry, the log and the indexer |
| `IA_LOG_KEYS` | public: the log's base58 public key(s) | the read API, the MCP server and any reader, which pin it and never take the key from the log itself |
| `SOLANA_RPC` | the RPC URL (it may carry a provider key, so it is treated as secret) | every function, and `/api/rpc`: the pages' JSON-RPC proxy (reads, and sending of transactions that call this program; wallets only sign; the URL never appears in an answer) |
| `IA_PROGRAM` | public: the program id | the registry and log |
| `IA_ANCHOR` | `1` from launch | the registry crank: anchor the log head on chain when it grew |
| `IA_LOG_URL`, `IA_REGISTRY_URL` | public | the read API |
| `STREAM` in `config.js` | public: the runner's live stream URL on its own host | `/live` and `/status`; empty until the first test runs, and the pages then never connect |

No key is ever printed, committed or sent to a page.

## Sealed by Apostille (optional)

The runner can send every model call through an Apostille gateway, which forwards the request
bytes to the provider unchanged, returns the provider's answer unchanged, and signs a receipt that commits to both. Two runner settings
switch it on:

| setting | kind | meaning |
|---|---|---|
| `IA_APOSTILLE_BASE` | public: the gateway's base URL | unset: models are called directly and nothing changes. Set: every Anthropic, OpenAI, Google, xAI and OpenRouter call goes to that provider's sealed route on the gateway; a provider without one is refused, and an answer without a receipt ends the run as a provider error |
| `IA_APOSTILLE_TAB` | secret: a tab token | sent as `Apostille-Tab`, so the calls are metered on that tab. The token is bound to one program and one cluster. A notary serves a tab only inside what it has reserved of the tab's deposit on chain, so before the first call the operator fetches the notary's signed reservation from the gateway and submits it (any fee payer can); without it the gateway refuses the call before anything reaches the provider |

With it on, each `assistant` entry of a transcript carries `body.apostille`: the receipt id, the notary, the program id and the cluster
the promise was signed for, the salt, the batch place, the leaf, the notary's signed promise and the receipt bytes. The entry already holds the exact request and the exact answer, so anyone with
the published transcript recomputes both commitments and checks them against the receipt with `@apostille/sdk` (pinning the program id
and the cluster yourself, not taking them from the file), then checks the receipt inside the notary's signed batch head at
`<gateway>/r/<id>`. Transcripts without the field stay valid; the run roots are
computed the same way over whatever each line holds.

What a receipt proves depends on the notary's grade: a Grade B notary signs with the operator's server key and proves only that this
server saw the exchange; Grade A keeps its key inside an attested confidential VM. Status: tested end to end on a local validator (the
notary and the tab on that chain, a lab gateway, Grade B) with real model calls; not yet switched on for published tests. This page will say so when it is.

## Scheduled jobs

Both refuse any caller without `Authorization: Bearer CRON_SECRET`.

| route | what it does |
|---|---|
| `/api/plant/crank` | fixes the delivery manifest when a plant window closes, appends verdict and reveal leaves when a test settles, cleans up old quotes, anchors the log head on chain when it grew |
| `/api/v1/cron` | the indexer's only writer: pulls new program events, replays them, and saves the shared index every read API instance loads |

Anyone can open a test, settle a docket or reap a closed round without us; the jobs only keep the off-chain records current.
