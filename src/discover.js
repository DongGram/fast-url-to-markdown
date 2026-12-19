// Page discovery for "siteUrl" mode: sitemaps first, then in-page links (handled in main.js).
const SKIP_EXT = /\.(png|jpe?g|gif|svg|webp|ico|css|js|mjs|json|xml|zip|gz|tar|pdf|mp4|mp3|wav|woff2?|ttf|eot|exe|dmg|apk)$/i;

// Absolute URL without #hash and without query string, or null if not a crawlable http(s) page.
export function normalizeUrl(href, base) {
    if (!href) return null;
    let u;
    try { u = new URL(href, base); } catch { return null; }
    if (!/^https?:$/.test(u.protocol)) return null;
    u.hash = '';
    u.search = '';
    if (SKIP_EXT.test(u.pathname)) return null;
    return u.href;
}

// "https://x.com/docs/guide/intro" -> "/docs/guide/" ; "https://x.com/docs/" -> "/docs/"
export function sectionPrefix(startUrl) {
    const { pathname } = new URL(startUrl);
    if (pathname.endsWith('/')) return pathname;
    const i = pathname.lastIndexOf('/');
    return i <= 0 ? '/' : pathname.slice(0, i + 1);
}

export function inSection(url, origin, prefix) {
    try {
        const u = new URL(url);
        return u.origin === origin && (u.pathname + '/').startsWith(prefix);
    } catch { return false; }
}

function locs(xml) {
    return [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, '&'));
}

// Reads sitemap.xml (and nested sitemap indexes) and returns page URLs inside the section.
export async function discoverFromSitemaps({ origin, declared = [], prefix = '/', limit = 50, fetchText, maxSitemaps = 20, onInfo = () => {} }) {
    const todo = [...new Set([...declared, `${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`])];
    const done = new Set();
    const pages = [];
    while (todo.length && done.size < maxSitemaps && pages.length < limit) {
        const sm = todo.shift();
        if (done.has(sm)) continue;
        done.add(sm);
        const xml = await fetchText(sm);
        if (!xml || !/<(urlset|sitemapindex)/i.test(xml)) { onInfo(`Sitemap ${sm}: ${xml ? 'not a sitemap' : 'not available'}`); continue; }
        onInfo(`Sitemap ${sm}: ${locs(xml).length} entries`);
        const isIndex = /<sitemapindex/i.test(xml);
        for (const loc of locs(xml)) {
            if (isIndex) {
                if (new URL(loc, origin).origin === origin) todo.push(loc);
                continue;
            }
            const u = normalizeUrl(loc);
            if (u && inSection(u, origin, prefix) && !pages.includes(u)) pages.push(u);
            if (pages.length >= limit) break;
        }
    }
    return pages;
}
