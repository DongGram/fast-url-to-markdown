# Fast URL to Markdown for LLMs

Turn a list of URLs into clean, LLM-ready Markdown. Each result has the page title, description, language, author, a token estimate and, if you want, ready-made chunks for embeddings and RAG.

- **Fast and cheap.** Plain HTTP requests, no headless browser. Hundreds of pages per minute.
- **You pay only for pages converted.** Failed pages, 404s and pages blocked by robots.txt cost nothing.
- **Agent-friendly.** Works well from AI agents through the Apify MCP server: one required input (`urls`), a strict output schema, no login or cookies needed.
- **Polite by default.** Respects robots.txt and sends an honest user agent.

## What you get for each URL

| Field | Meaning |
| --- | --- |
| `url`, `finalUrl` | Input URL and the URL after redirects |
| `ok` | `true` if Markdown was produced (only these are charged) |
| `title`, `description`, `language`, `author`, `published` | Page metadata |
| `markdown` | Main content as clean Markdown (headings, lists, tables, code blocks, absolute links) |
| `wordCount`, `tokenEstimate` | Size of the Markdown (tokens ≈ characters / 4) |
| `chunks` | When `chunkSize` > 0: `[{ index, text, tokenEstimate }]`, split on paragraphs, with the current heading repeated |
| `error` | Why a page failed |

## Example input

```json
{
  "urls": ["https://docs.apify.com/platform/actors"],
  "mode": "article",
  "includeLinks": true,
  "chunkSize": 500
}
```

## Example output

```json
{
  "url": "https://docs.apify.com/platform/actors",
  "ok": true,
  "title": "Actors | Platform | Apify Documentation",
  "markdown": "## Actors\n\nActors are serverless cloud programs...",
  "wordCount": 812,
  "tokenEstimate": 1240,
  "chunks": [{ "index": 0, "text": "## Actors\n\n...", "tokenEstimate": 498 }]
}
```

## Options

- **Extraction mode**: `article` keeps the main content only (menus, ads and footers removed). `full` converts the whole page body.
- **Keep links / Keep images**: turn links off for plain text that uses fewer tokens.
- **Chunk size**: about how many tokens per chunk. 0 = no chunks.
- **Respect robots.txt**: on by default. Turn it off only for sites you own or have permission to fetch.
- **Timeout** and **Parallel requests**.

## Limits

- Pages that need JavaScript to show their text will return little or no Markdown. Use a browser-based Actor for those.
- Pages behind a login, paywall or bot protection are not supported.
- Maximum page size is 5 MB. HTML and plain text only (no PDF yet).

## Pricing

Pay per event: you are charged once per page successfully converted to Markdown. See the Pricing tab for the current price.

## Responsible use

Only fetch pages you are allowed to access and process. Do not use this Actor to collect personal data. You are responsible for following each website's terms and applicable law.

This Actor's code was written with the help of AI and reviewed by the maintainer.
