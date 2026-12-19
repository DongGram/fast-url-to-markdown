import { Actor, log } from 'apify';
import robotsParser from 'robots-parser';
import { parseHTML } from 'linkedom';
import { htmlToMarkdown, chunkMarkdown } from './convert.js';
import { discoverFromSitemaps, sectionPrefix, inSection, normalizeUrl } from './discover.js';

const UA = 'FastUrlToMarkdownBot/0.2 (+https://apify.com/dongram/fast-url-to-markdown)';
const EVENT = 'page-converted';
const MAX_BYTES = 5 * 1024 * 1024;

await Actor.init();

const input = (await Actor.getInput()) ?? {};
const {
    urls = [],
    siteUrl = '',
    maxPages = 50,
    useSitemap = true,
    stayInSection = true,
    outputMode = 'pages',
    mode = 'article',
    includeLinks = true,
    includeImages = false,
    chunkSize = 0,
    respectRobotsTxt = true,
    timeoutSecs = 20,
    maxConcurrency = 10,
} = input;

const effectiveChunkSize = outputMode === 'chunks' && !(chunkSize > 0) ? 500 : chunkSize;
const pageLimit = Math.max(1, Math.min(Number(maxPages) || 50, 5000));

const listed = [...new Set((urls || [])
    .map((u) => (typeof u === 'string' ? u : u?.url))
    .filter(Boolean)
    .map((u) => u.trim()))];

let crawl = null;
if (siteUrl && siteUrl.trim()) {
    const start = normalizeUrl(siteUrl.trim());
    if (!start) await Actor.fail('"siteUrl" must be an http(s) URL.');
    crawl = { start, origin: new URL(start).origin, prefix: stayInSection ? sectionPrefix(start) : '/' };
}

if (!listed.length && !crawl) {
    await Actor.fail('Add at least one URL in "urls", or a "siteUrl" to convert a whole site or docs section.');
}

const robotsCache = new Map();
async function getRobots(origin) {
    if (!robotsCache.has(origin)) {
        robotsCache.set(origin, (async () => {
            const robotsUrl = `${origin}/robots.txt`;
            try {
                const r = await fetch(robotsUrl, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(8000) });
                return robotsParser(robotsUrl, r.ok ? await r.text() : '');
            } catch {
                return robotsParser(robotsUrl, '');
            }
        })());
    }
    return robotsCache.get(origin);
}
async function allowedByRobots(url) {
    if (!respectRobotsTxt) return true;
    const robots = await getRobots(new URL(url).origin);
    return robots.isAllowed(url, UA) !== false;
}

async function fetchText(url, ms, quiet = false) {
    const r = await fetch(url, { headers: { 'user-agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(ms) });
    if (!r.ok) { if (!quiet) log.warning(`Fetch ${url} -> HTTP ${r.status}`); return null; }
    return r.text();
}

function extractLinks(html, baseUrl) {
    const out = [];
    try {
        const { document } = parseHTML(html);
        for (const a of document.querySelectorAll('a[href]')) {
            const u = normalizeUrl(a.getAttribute('href'), baseUrl);
            if (u) out.push(u);
        }
    } catch { /* ignore */ }
    return out;
}

async function processUrl(url) {
    const base = { url, fetchedAt: new Date().toISOString() };
    try {
        const p = new URL(url);
        if (!/^https?:$/.test(p.protocol)) throw new Error('only http(s)');
    } catch {
        return { item: { ...base, ok: false, error: 'Invalid URL (only http and https are supported).' } };
    }
    if (!(await allowedByRobots(url))) {
        return { item: { ...base, ok: false, error: 'Blocked by robots.txt (set respectRobotsTxt to false only if you have permission).' } };
    }
    try {
        const res = await fetch(url, {
            redirect: 'follow',
            headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5' },
            signal: AbortSignal.timeout(timeoutSecs * 1000),
        });
        const contentType = res.headers.get('content-type') || '';
        const meta = { statusCode: res.status, finalUrl: res.url };
        if (!res.ok) return { item: { ...base, ...meta, ok: false, error: `HTTP ${res.status}` } };
        if (!/html|xml|text\/plain/.test(contentType)) {
            return { item: { ...base, ...meta, ok: false, error: `Unsupported content type: ${contentType}` } };
        }
        const buf = await res.arrayBuffer();
        if (buf.byteLength > MAX_BYTES) return { item: { ...base, ...meta, ok: false, error: 'Page larger than 5 MB.' } };
        const html = new TextDecoder('utf-8').decode(buf);
        const isText = /text\/plain/.test(contentType);
        const out = isText
            ? { title: null, description: null, language: null, author: null, published: null, extractor: 'plain-text', markdown: html.trim(), wordCount: html.split(/\s+/).filter(Boolean).length, tokenEstimate: Math.ceil(html.length / 4) }
            : htmlToMarkdown(html, res.url || url, { includeLinks, includeImages, mode });
        const links = crawl && !isText ? extractLinks(html, res.url || url) : [];
        if (!out.markdown) return { item: { ...base, ...meta, ok: false, error: 'No readable text found (page may need JavaScript).' }, links };
        return { item: { ...base, ...meta, ok: true, ...out, chunks: chunkMarkdown(out.markdown, effectiveChunkSize) }, links };
    } catch (e) {
        return { item: { ...base, ok: false, error: e?.name === 'TimeoutError' ? `Timed out after ${timeoutSecs}s` : String(e?.message || e) } };
    }
}

// ---- Build the work queue -------------------------------------------------
const seen = new Set();
const queue = [];
function enqueue(u) {
    if (!u || seen.has(u)) return;
    if (crawl && seen.size >= listed.length + pageLimit) return;
    seen.add(u);
    queue.push(u);
}
listed.forEach(enqueue);

if (crawl) {
    // Follow redirects of the start URL first, so the section is taken from where the docs really live
    // (e.g. /platform/actors/ -> /actors).
    try {
        const r = await fetch(crawl.start, { headers: { 'user-agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(timeoutSecs * 1000) });
        const finalUrl = normalizeUrl(r.url);
        if (finalUrl && finalUrl !== crawl.start) {
            log.info(`Start URL redirects to ${finalUrl}`);
            const wasSection = crawl.start.endsWith('/');
            const f = new URL(finalUrl);
            crawl.start = finalUrl;
            crawl.origin = f.origin;
            if (stayInSection) {
                crawl.prefix = wasSection && !f.pathname.endsWith('/') ? `${f.pathname}/` : sectionPrefix(finalUrl);
            }
        }
        r.body?.cancel?.();
    } catch { /* the main loop reports the error */ }
    let fromSitemap = [];
    if (useSitemap) {
        const robots = await getRobots(crawl.origin);
        const declared = typeof robots.getSitemaps === 'function' ? robots.getSitemaps() : [];
        fromSitemap = await discoverFromSitemaps({
            origin: crawl.origin,
            declared,
            prefix: crawl.prefix,
            limit: pageLimit,
            fetchText: (u) => fetchText(u, 20000, true).catch((e) => { log.warning(`Sitemap fetch failed: ${u} (${e?.message || e})`); return null; }),
            onInfo: (m) => log.info(m),
        });
        log.info(`Sitemap: found ${fromSitemap.length} page(s) under ${crawl.origin}${crawl.prefix}`);
    }
    enqueue(crawl.start);
    fromSitemap.forEach(enqueue);
}

// ---- Run ------------------------------------------------------------------
let okCount = 0;
let failCount = 0;
let stop = false;
let active = 0;

async function save(item) {
    if (outputMode === 'chunks' && item.ok) {
        const { chunks, markdown, ...pageMeta } = item;
        const rows = (chunks || []).map((c) => ({
            url: pageMeta.url,
            finalUrl: pageMeta.finalUrl,
            ok: true,
            title: pageMeta.title,
            language: pageMeta.language,
            chunkIndex: c.index,
            chunkCount: chunks.length,
            text: c.text,
            tokenEstimate: c.tokenEstimate,
            fetchedAt: pageMeta.fetchedAt,
        }));
        await Actor.pushData(rows);
    } else {
        await Actor.pushData(item);
    }
}

async function worker() {
    while (!stop) {
        const url = queue.shift();
        if (!url) {
            if (active === 0) return;
            await new Promise((r) => setTimeout(r, 100));
            continue;
        }
        active++;
        try {
            const { item, links = [] } = await processUrl(url);
            if (crawl && url === crawl.start) log.info(`Start page: ${links.length} link(s) found, ${links.filter((l) => inSection(l, crawl.origin, crawl.prefix)).length} inside ${crawl.prefix}.`);
            if (crawl && links.length) {
                for (const l of links) if (inSection(l, crawl.origin, crawl.prefix)) enqueue(l);
            }
            if (item.ok) {
                // Charge only for pages that produced Markdown. Failed pages are free.
                const res = await Actor.charge({ eventName: EVENT });
                await save(item);
                okCount++;
                if (res?.eventChargeLimitReached) {
                    log.warning('Your maximum cost per run was reached. Stopping.');
                    stop = true;
                }
            } else {
                await save(item);
                failCount++;
            }
        } finally {
            active--;
        }
    }
}

await Promise.all(Array.from({ length: Math.max(1, Math.min(maxConcurrency, 50)) }, worker));
log.info(`Done. Converted ${okCount} page(s), ${failCount} failed (not charged).`);
await Actor.exit();
