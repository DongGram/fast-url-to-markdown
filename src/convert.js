// Pure HTML -> Markdown conversion. No network here, so it is easy to test.
import { parseHTML } from 'linkedom';
import { Readability } from '@mozilla/readability';
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';

const NOISE = 'script, style, noscript, iframe, svg, canvas, form, nav, footer, header, aside, [role="navigation"], [aria-hidden="true"]';

function makeTurndown(includeLinks, includeImages) {
    const td = new TurndownService({
        headingStyle: 'atx',
        codeBlockStyle: 'fenced',
        bulletListMarker: '-',
        emDelimiter: '*',
    });
    td.use(gfm);
    if (!includeLinks) {
        td.addRule('plainLinks', { filter: 'a', replacement: (content) => content });
    }
    if (!includeImages) {
        td.addRule('noImages', { filter: 'img', replacement: () => '' });
    }
    return td;
}

function absolutize(document, baseUrl) {
    for (const el of document.querySelectorAll('a[href], img[src]')) {
        const attr = el.tagName === 'A' ? 'href' : 'src';
        try {
            el.setAttribute(attr, new URL(el.getAttribute(attr), baseUrl).href);
        } catch { /* leave as is */ }
    }
}

function meta(document, names) {
    for (const n of names) {
        const el = document.querySelector(`meta[name="${n}"], meta[property="${n}"]`);
        const v = el?.getAttribute('content')?.trim();
        if (v) return v;
    }
    return null;
}

export function tidy(md) {
    return md
        .replace(/\r/g, '')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/^(\s*)([-*]|\d+\.) {2,}/gm, '$1$2 ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

// Rough token estimate (~4 characters per token for English text). Labelled as an estimate in the output.
export function estimateTokens(text) {
    return Math.ceil(text.length / 4);
}

// Split a long block on sentence ends, then on spaces, never inside a word.
function splitLong(text, maxChars) {
    const parts = [];
    let cur = '';
    for (const sentence of text.split(/(?<=[.!?])\s+/)) {
        const words = sentence.length > maxChars ? sentence.split(/\s+/) : [sentence];
        for (const w of words) {
            if (cur && cur.length + w.length + 1 > maxChars) { parts.push(cur); cur = w; } else { cur = cur ? `${cur} ${w}` : w; }
        }
    }
    if (cur) parts.push(cur);
    return parts;
}

// Split Markdown into chunks of about `size` tokens, on paragraph boundaries, with heading context kept.
export function chunkMarkdown(md, size) {
    if (!size || size <= 0) return null;
    const maxChars = size * 4;
    const blocks = md.split(/\n{2,}/);
    const chunks = [];
    let cur = '';
    let heading = '';
    for (const b of blocks) {
        if (/^#{1,6} /.test(b)) {
            heading = b;
            // Start a new chunk at each heading so a chunk never ends with a dangling heading.
            if (cur) { chunks.push(cur); cur = ''; }
        }
        const piece = b.length > maxChars ? splitLong(b, maxChars) : [b];
        for (const p of piece) {
            if (cur && (cur.length + p.length + 2) > maxChars) {
                if (cur !== heading) chunks.push(cur);
                cur = heading && !p.startsWith('#') ? `${heading}\n\n${p}` : p;
            } else {
                cur = cur ? `${cur}\n\n${p}` : p;
            }
        }
    }
    if (cur) chunks.push(cur);
    return chunks.map((text, index) => ({ index, text, tokenEstimate: estimateTokens(text) }));
}

export function htmlToMarkdown(html, url, opts = {}) {
    const { includeLinks = true, includeImages = false, mode = 'article' } = opts;
    const { document } = parseHTML(html);
    absolutize(document, url);

    const title = meta(document, ['og:title', 'twitter:title']) || document.querySelector('title')?.textContent?.trim() || null;
    const description = meta(document, ['description', 'og:description', 'twitter:description']);
    const language = document.documentElement?.getAttribute('lang') || null;
    const author = meta(document, ['author', 'article:author']);
    const published = meta(document, ['article:published_time', 'date', 'pubdate']);

    let contentHtml = null;
    let extractor = 'full-page';
    if (mode === 'article') {
        try {
            const clone = parseHTML(document.toString()).document;
            const art = new Readability(clone, { charThreshold: 200 }).parse();
            if (art?.content && (art.textContent || '').trim().length >= 200) {
                contentHtml = art.content;
                extractor = 'readability';
            }
        } catch { /* fall back below */ }
    }
    if (!contentHtml) {
        document.querySelectorAll(NOISE).forEach((el) => el.remove());
        contentHtml = (document.querySelector('main, article, [role="main"]') || document.body)?.innerHTML || '';
    }

    const md = tidy(makeTurndown(includeLinks, includeImages).turndown(contentHtml));
    return {
        title, description, language, author, published, extractor,
        markdown: md,
        wordCount: md ? md.split(/\s+/).filter(Boolean).length : 0,
        tokenEstimate: estimateTokens(md),
    };
}
