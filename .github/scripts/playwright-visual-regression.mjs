import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const safeName = (value) => Buffer.from(value).toString('base64url');
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

export function getRoutes(text = '', sitemapText = '') {
  const routes = new Set(text.split(/\r?\n/).map((item) => item.trim()).filter(Boolean));
  for (const match of sitemapText.matchAll(/<loc>(.*?)<\/loc>/gs)) {
    const url = match[1].replaceAll('&amp;', '&').trim();
    const parsed = new URL(url);
    routes.add(`${parsed.pathname}${parsed.search}`);
  }
  return [...routes];
}

export async function compareImages({ PNG, pixelmatch }, baselineBytes, currentBytes, diffPath, threshold, maxDiffPixels) {
  const baseline = PNG.sync.read(baselineBytes);
  const current = PNG.sync.read(currentBytes);
  if (baseline.width !== current.width || baseline.height !== current.height) {
    const diff = new PNG({ width: Math.max(baseline.width, current.width), height: Math.max(baseline.height, current.height) });
    for (let i = 0; i < diff.data.length; i += 4) diff.data.set([255, 0, 0, 255], i);
    await fs.mkdir(path.dirname(diffPath), { recursive: true });
    await fs.writeFile(diffPath, PNG.sync.write(diff));
    return { mismatch: true, pixels: Math.max(baseline.width * baseline.height, current.width * current.height), reason: `dimensions ${baseline.width}x${baseline.height} → ${current.width}x${current.height}` };
  }
  const diff = new PNG({ width: current.width, height: current.height });
  const pixels = pixelmatch(baseline.data, current.data, diff.data, current.width, current.height, { threshold, includeAA: false });
  await fs.mkdir(path.dirname(diffPath), { recursive: true });
  await fs.writeFile(diffPath, PNG.sync.write(diff));
  return { mismatch: pixels > maxDiffPixels, pixels, reason: '' };
}

async function main() {
  const { chromium, firefox, webkit } = await import('playwright');
  const { default: pixelmatch } = await import('pixelmatch');
  const { PNG } = await import('pngjs');
  const outDir = process.env.OUTPUT_DIR || 'visual-regression-results';
  const baseDir = process.env.BASELINE_DIR || '.visual-baselines';
  const baseUrl = process.env.BASE_URL;
  const viewports = JSON.parse(process.env.VIEWPORTS || '[]');
  let sitemapXml = process.env.SITEMAP_XML || '';
  if (process.env.SITEMAP_URL) {
    const response = await fetch(process.env.SITEMAP_URL);
    if (!response.ok) throw new Error(`Sitemap request failed with HTTP ${response.status}`);
    sitemapXml = await response.text();
  }
  const routeInput = process.env.ROUTES ?? '';
  const routes = getRoutes(routeInput || (!process.env.SITEMAP_URL && !sitemapXml ? '/' : ''), sitemapXml);
  if (routes.length === 0) throw new Error('No routes found. Set routes or provide a sitemap containing <loc> entries.');
  const masks = (process.env.MASK_SELECTORS || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const browserType = { chromium, firefox, webkit }[process.env.BROWSER || 'chromium'];
  if (!baseUrl || !browserType || viewports.length === 0) throw new Error('BASE_URL, a supported BROWSER, and at least one viewport are required.');

  await fs.mkdir(outDir, { recursive: true });
  const browser = await browserType.launch();
  const results = [];
  try {
    for (const route of routes) {
      for (const viewport of viewports) {
        const key = `${safeName(route)}-${safeName(viewport.name)}.png`;
        const currentPath = path.join(outDir, 'current', key);
        const baselinePath = path.join(baseDir, key);
        const diffPath = path.join(outDir, 'diff', key);
        await fs.mkdir(path.dirname(currentPath), { recursive: true });
        let page;
        try {
          page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height }, colorScheme: process.env.THEME || 'light', reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'UTC', deviceScaleFactor: 1, ...(process.env.STORAGE_STATE ? { storageState: process.env.STORAGE_STATE } : {}) });
          const response = await page.goto(new URL(route, baseUrl).href, { waitUntil: 'networkidle', timeout: 60000 });
          if (!response || response.status() >= 400) throw new Error(`navigation returned HTTP ${response?.status() ?? 'no response'}`);
          await page.evaluate(() => document.fonts.ready.then(() => true));
          await page.screenshot({ path: currentPath, fullPage: true, animations: 'disabled', mask: masks.map((selector) => page.locator(selector)) });
          if (process.env.UPDATE_BASELINES === 'true') {
            await fs.mkdir(path.dirname(baselinePath), { recursive: true });
            await fs.copyFile(currentPath, baselinePath);
            results.push({ route, viewport: viewport.name, status: 'baseline-created', currentPath, baselinePath: currentPath });
            continue;
          }
          try {
            const baseline = await fs.readFile(baselinePath);
            const current = await fs.readFile(currentPath);
            const result = await compareImages({ PNG, pixelmatch }, baseline, current, diffPath, Number(process.env.THRESHOLD ?? 0.1), Number(process.env.MAX_DIFF_PIXELS ?? 0));
            const baselineArtifactPath = path.join(outDir, 'baseline', key);
            await fs.mkdir(path.dirname(baselineArtifactPath), { recursive: true });
            await fs.writeFile(baselineArtifactPath, baseline);
            results.push({ route, viewport: viewport.name, status: result.mismatch ? 'mismatch' : 'pass', pixels: result.pixels, reason: result.reason, currentPath, baselinePath: baselineArtifactPath, diffPath });
          } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            results.push({ route, viewport: viewport.name, status: 'missing-baseline', currentPath, baselinePath });
          }
        } catch (error) {
          results.push({ route, viewport: viewport.name, status: 'navigation-failed', reason: error.message, currentPath });
        } finally {
          await page?.close();
        }
      }
    }
  } finally {
    await browser.close();
  }

  const expected = new Set();
  for (const route of routes) for (const viewport of viewports) expected.add(`${safeName(route)}-${safeName(viewport.name)}.png`);
  let baselineFiles = [];
  try { baselineFiles = (await fs.readdir(baseDir)).filter((file) => file.endsWith('.png')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (process.env.UPDATE_BASELINES === 'true') {
    for (const file of baselineFiles) if (!expected.has(file)) await fs.rm(path.join(baseDir, file));
    baselineFiles = [];
  }
  for (const file of baselineFiles) {
    if (expected.has(file)) continue;
    const baselineArtifactPath = path.join(outDir, 'baseline', file);
    await fs.mkdir(path.dirname(baselineArtifactPath), { recursive: true });
    await fs.copyFile(path.join(baseDir, file), baselineArtifactPath);
    results.push({ route: file, viewport: '', status: 'deleted-page', baselinePath: baselineArtifactPath });
  }

  const image = (file) => path.relative(outDir, file).split(path.sep).join('/');
  const rows = results.map((r) => `<tr><td>${escapeHtml(r.route)}</td><td>${escapeHtml(r.viewport)}</td><td>${escapeHtml(r.status)}</td><td>${r.pixels ?? ''} ${escapeHtml(r.reason || '')}</td><td>${r.currentPath ? `<a href="${escapeHtml(image(r.currentPath))}">current</a>` : ''} ${r.baselinePath && r.status !== 'missing-baseline' ? `<a href="${escapeHtml(path.relative(outDir, r.baselinePath).split(path.sep).join('/'))}">baseline</a>` : ''} ${r.diffPath ? `<a href="${escapeHtml(image(r.diffPath))}">diff</a>` : ''}</td></tr>`).join('\n');
  await fs.writeFile(path.join(outDir, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Visual regression report</title><style>body{font:14px system-ui;margin:2rem}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:.5rem;text-align:left}</style><h1>Visual regression report</h1><table><thead><tr><th>Route</th><th>Viewport</th><th>Result</th><th>Diff pixels / details</th><th>Images</th></tr></thead><tbody>${rows}</tbody></table>`);
  const counts = Object.fromEntries(['pass', 'baseline-created', 'mismatch', 'missing-baseline', 'navigation-failed', 'deleted-page'].map((status) => [status, results.filter((r) => r.status === status).length]));
  const summary = `## Visual regression\n\n| Result | Count |\n|---|---:|\n${Object.entries(counts).map(([status, count]) => `| ${status} | ${count} |`).join('\n')}\n\n${results.filter((r) => r.status !== 'pass').map((r) => `- **${r.status}** ${r.route} ${r.viewport}: ${r.reason || ''}`).join('\n') || 'All screenshots match approved baselines.'}\n\nSee the visual-regression-report artifact for the HTML gallery and images.\n`;
  await fs.writeFile(path.join(outDir, 'summary.md'), summary);
  if (counts['navigation-failed']) process.exitCode = 3;
  else if (counts['missing-baseline']) process.exitCode = 2;
  else if (counts.mismatch || counts['deleted-page']) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch((error) => { console.error(error); process.exitCode = 3; });
