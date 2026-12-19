# Docs to Markdown & RAG Chunks for LLMs

Point it at a documentation site (or any list of URLs) and get clean Markdown, or ready-to-embed chunks, for your RAG pipeline, chatbot or AI agent.

- **Whole docs section in one run.** Give a start URL like `https://docs.example.com/guide/`. Pages are found through the sitemap and in-page links, and only that section is converted.
- **Chunks ready for a vector database.** Choose "One row per chunk" and each dataset row is `{ url, title, chunkIndex, text, tokenEstimate }`. Chunks break at headings and sentences, never mid-word.
- **Cheap and fast.** Plain HTTP, no headless browser. **$0.60 per 1,000 pages.** Failed pages, 404s and pages blocked by robots.txt are free.
- **Agent-friendly.** Simple input, strict output schema, no login or cookies. Works from AI agents through the Apify MCP server.
- **Polite by default.** Respects robots.txt and sends an honest user agent.

## Quick start

Convert a docs section into chunks:

```json
{
  "siteUrl": "https://docs.apify.com/platform/actors/",
  "maxPages": 100,
  "outputMode": "chunks",
  "chunkSize": 500
}
```

Convert specific pages into Markdown:

```json
{
  "urls": ["https://docs.apify.com/platform/actors"]
}
```

## Output

**One row per page** (`outputMode: "pages"`):

| Field | Meaning |
| --- | --- |
| `url`, `finalUrl` | Requested URL and URL after redirects |
| `ok` | `true` if Markdown was produced (only these are charged) |
| `title`, `description`, `language`, `author`, `published` | Page metadata |
| `markdown` | Main content as clean Markdown (headings, lists, tables, code blocks, absolute links) |
| `wordCount`, `tokenEstimate` | Size of the Markdown (tokens ≈ characters / 4) |
| `chunks` | When `chunkSize` > 0: `[{ index, text, tokenEstimate }]` |
| `error` | Why a page failed |

**One row per chunk** (`outputMode: "chunks"`): `url`, `finalUrl`, `title`, `language`, `chunkIndex`, `chunkCount`, `text`, `tokenEstimate`, `fetchedAt`. Export the dataset as JSON or CSV and load it straight into Pinecone, Qdrant, pgvector, LangChain or LlamaIndex.

## Options

- **Whole site or docs section**: start URL. With "Stay inside the start section" on (default), only pages under that folder are converted.
- **Max pages**: upper limit for site mode (default 50).
- **Use sitemap.xml**: on by default; in-page links are followed as well.
- **Output format**: one row per page, or one row per chunk.
- **Extraction mode**: `article` keeps the main content only (menus, ads and footers removed); `full` converts the whole page body.
- **Keep links / Keep images**, **Chunk size**, **Respect robots.txt**, **Timeout**, **Parallel requests**.

## Pricing

Pay per event: **$0.0006 per page converted** ($0.60 per 1,000 pages) plus a tiny Actor start fee. Example: a 300-page docs site costs about $0.18. Failed pages cost nothing.

## Limits

- Pages that need JavaScript to show their text return little or no Markdown.
- Pages behind a login, paywall or bot protection are not supported.
- HTML and plain text only (no PDF yet). Maximum page size 5 MB.

## Responsible use

Only fetch pages you are allowed to access and process, such as your own docs or public documentation that permits it. Do not collect personal data. You are responsible for following each website's terms and applicable law.

This Actor's code was written with the help of AI and reviewed by the maintainer.
