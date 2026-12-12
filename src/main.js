import { Actor, log } from 'apify';
import robotsParser from 'robots-parser';
import { htmlToMarkdown, chunkMarkdown } from './convert.js';

const UA = 'FastUrlToMarkdownBot/0.1 (+https://apify.com/store)';
const EVENT = 'page-converted';
const MAX_BYTES = 5 * 1024 * 1024;

await Actor.init();

const input = (await Actor.getInput()) ?? {};
const {
    urls = [],
    mode = 'article',
    includeLinks = true,
    includeImages = false,
    chunkSize = 0,
    respectRobotsTxt = true,
    timeoutSecs = 20,
    maxConcurrency = 10,
} = input;

const list = [...new Set((urls || [])
    .map((u) => (typeof u === 'string' ? u : u?.url))
    .filter(Boolean)
    .map((u) => u.trim()))];

if (!list.length) {
    await Actor.fail('Input "urls" is empty. Add at least one http(s) URL.');
}

const robotsCache = new Map();
async function allowedByRobots(url) {
    if (!respectRobotsTxt) return true;
    const { origin } = new URL(url);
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
    const robots = await robotsCache.get(origin);
    return robots.isAllowed(url, UA) !== false;
}

let stop = false;

async function processUrl(url) {
    const base = { url, fetchedAt: new Date().toISOString() };
    let parsed;
    try {
        parsed = new URL(url);
        if (!/^https?:$/.test(parsed.protocol)) throw new Error('only http(s)');
    } catch {
        return { ...base, ok: false, error: 'Invalid URL (only http and https are supported).' };
    }
    if (!(await allowedByRobots(url))) {
        return { ...base, ok: false, error: 'Blocked by robots.txt (set respectRobotsTxt to false only if you have permission).' };
    }
    try {
        const res = await fetch(url, {
            redirect: 'follow',
            headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5' },
            signal: AbortSignal.timeout(timeoutSecs * 1000),
        });
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok) return { ...base, ok: false, statusCode: res.status, finalUrl: res.url, error: `HTTP ${res.status}` };
        if (!/html|xml|text\/plain/.test(contentType)) {
            return { ...base, ok: false, statusCode: res.status, finalUrl: res.url, error: `Unsupported content type: ${contentType}` };
        }
        const buf = await res.arrayBuffer();
        if (buf.byteLength > MAX_BYTES) return { ...base, ok: false, statusCode: res.status, finalUrl: res.url, error: 'Page larger than 5 MB.' };
        const html = new TextDecoder('utf-8').decode(buf);
        const out = /text\/plain/.test(contentType)
            ? { title: null, description: null, language: null, author: null, published: null, extractor: 'plain-text', markdown: html.trim(), wordCount: html.split(/\s+/).filter(Boolean).length, tokenEstimate: Math.ceil(html.length / 4) }
            : htmlToMarkdown(html, res.url || url, { includeLinks, includeImages, mode });
        if (!out.markdown) return { ...base, ok: false, statusCode: res.status, finalUrl: res.url, error: 'No readable text found (page may need JavaScript).' };
        return { ...base, ok: true, statusCode: res.status, finalUrl: res.url, ...out, chunks: chunkMarkdown(out.markdown, chunkSize) };
    } catch (e) {
        return { ...base, ok: false, error: e?.name === 'TimeoutError' ? `Timed out after ${timeoutSecs}s` : String(e?.message || e) };
    }
}

let okCount = 0;
let failCount = 0;
const queue = [...list];
async function worker() {
    while (queue.length && !stop) {
        const url = queue.shift();
        const item = await processUrl(url);
        if (item.ok) {
            // Charge only for pages that produced Markdown. Failed pages are free.
            const res = await Actor.charge({ eventName: EVENT });
            await Actor.pushData(item);
            okCount++;
            if (res?.eventChargeLimitReached) {
                log.warning('Your maximum cost per run was reached. Stopping.');
                stop = true;
            }
        } else {
            await Actor.pushData(item);
            failCount++;
        }
    }
}

await Promise.all(Array.from({ length: Math.max(1, Math.min(maxConcurrency, 50)) }, worker));
log.info(`Done. Converted ${okCount} page(s), ${failCount} failed (not charged).`);
await Actor.exit();
