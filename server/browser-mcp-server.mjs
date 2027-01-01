/**
 * MDE Agent Workspace — Background Browser Automation MCP Server
 *
 * Streamable HTTP MCP Server (JSON-RPC 2.0, MCP 2025-03-26) powered by
 * Playwright with headless Chrome or Chromium.
 *
 * Start with:
 *   npm run mcp:browser
 *
 * Default endpoint: http://127.0.0.1:8788/mcp
 */

import http from 'node:http'
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { serviceAccess } from './service-access.mjs'
import { existsSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import path from 'node:path'

const PORT = Number(process.env.MDE_BROWSER_MCP_PORT || 8788)
const HOST = process.env.MDE_BROWSER_MCP_HOST || '127.0.0.1'
const PROFILE_DIR = path.resolve(process.env.MDE_BROWSER_PROFILE_DIR || '.browser-mcp-profile')
const PROTOCOL_VERSION = '2025-03-26'

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

async function searchViaBingRss(query, maxResults) {
  const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&format=rss&count=${maxResults}`
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept-Language': 'th,en-US;q=0.9,en;q=0.8',
    },
    signal: AbortSignal.timeout(10000),
  })
  if (!res.ok) return []
  const xml = await res.text()
  const items = []
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi
  let m
  while ((m = itemRegex.exec(xml)) !== null && items.length < maxResults) {
    const block = m[1]
    const title = decodeXmlEntities(block.match(/<title>([\s\S]*?)<\/title>/i)?.[1])
    const link = decodeXmlEntities(block.match(/<link>([\s\S]*?)<\/link>/i)?.[1])
    const snippet = decodeXmlEntities(block.match(/<description>([\s\S]*?)<\/description>/i)?.[1])
    if (title && /^https?:\/\//i.test(link)) {
      items.push({ title, url: link, snippet })
    }
  }
  return items
}

async function searchViaWikipedia(query, maxResults) {
  const hasThai = /[\u0E00-\u0E7F]/.test(query)
  const langs = hasThai ? ['th', 'en'] : ['en']
  const items = []
  for (const lang of langs) {
    if (items.length >= maxResults) break
    try {
      const api = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=${maxResults}&utf8=1&format=json`
      const res = await fetch(api, {
        headers: { 'User-Agent': 'MDE-Agent-Workspace/1.0 (https://github.com/winai543/mde)' },
        signal: AbortSignal.timeout(8000),
      })
      if (!res.ok) continue
      const data = await res.json()
      for (const hit of data?.query?.search ?? []) {
        if (items.length >= maxResults) break
        const title = String(hit.title || '').trim()
        if (!title) continue
        items.push({
          title: `${title} (Wikipedia ${lang.toUpperCase()})`,
          url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
          snippet: decodeXmlEntities(hit.snippet || ''),
        })
      }
    } catch {
      // continue to next language
    }
  }
  return items
}

async function searchViaTavilyOrBrave(query, maxResults) {
  if (process.env.TAVILY_API_KEY) {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: process.env.TAVILY_API_KEY,
        query,
        max_results: maxResults,
      }),
      signal: AbortSignal.timeout(10000),
    })
    if (res.ok) {
      const data = await res.json()
      return (data.results ?? []).map((r) => ({
        title: String(r.title || ''),
        url: String(r.url || ''),
        snippet: String(r.content || '').slice(0, 300),
      }))
    }
  }
  if (process.env.BRAVE_API_KEY) {
    const res = await fetch(
      `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${maxResults}`,
      {
        headers: { Accept: 'application/json', 'X-Subscription-Token': process.env.BRAVE_API_KEY },
        signal: AbortSignal.timeout(10000),
      },
    )
    if (res.ok) {
      const data = await res.json()
      return (data.web?.results ?? []).map((r) => ({
        title: String(r.title || ''),
        url: String(r.url || ''),
        snippet: String(r.description || '').slice(0, 300),
      }))
    }
  }
  return []
}

// ============================================================================
// Chrome / Chromium Discovery and Playwright
// ============================================================================

function findChromeExecutable() {
  const candidates = [
    process.env.MDE_CHROME_PATH,
    process.env.CHROME_PATH,
    // macOS
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    // Linux
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    // Windows
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean)

  for (const bin of candidates) {
    if (existsSync(bin)) return bin
  }
  return null
}

function assertWebUrl(url) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url) || !URL.canParse(url)) {
    throw new Error('A valid http:// or https:// URL is required.')
  }
}

class BrowserManager {
  context = null
  launchPromise = null
  scope = new AsyncLocalStorage()
  pageIds = new WeakMap()
  nextPageId = 0
  pending = Promise.resolve()
  closing = false

  constructor(profile) { this.profile = profile }

  run(session, operation) {
    const result = this.pending.then(() => {
      if (this.closing) throw new Error('Browser MCP is shutting down.')
      return this.scope.run(session, operation)
    })
    this.pending = result.catch(() => {})
    return result
  }

  async getContext() {
    if (this.closing) throw new Error('Browser MCP is shutting down.')
    if (this.context) return this.context
    if (!this.launchPromise) {
      this.launchPromise = this.launch().finally(() => { this.launchPromise = null })
    }
    return this.launchPromise
  }

  async launch() {
    const executablePath = findChromeExecutable()
    if (!executablePath) throw new Error('Install Chrome or Chromium, or set MDE_CHROME_PATH to its executable.')
    const context = await chromium.launchPersistentContext(this.profile, {
      executablePath,
      headless: true,
      viewport: { width: 1280, height: 860 },
      timeout: 15000,
      handleSIGINT: false,
      handleSIGTERM: false,
    })
    context.setDefaultTimeout(8000)
    context.setDefaultNavigationTimeout(12000)
    context.once('close', () => {
      if (this.context === context) {
        this.context = null
      }
    })
    this.context = context
    return context
  }

  trackPage(page) {
    const scope = this.scope.getStore()
    scope.pages.add(page)
    page.once('close', () => scope.pages.delete(page))
    page.on('popup', popup => this.scope.run(scope, () => this.trackPage(popup)))
    return page
  }

  async getPage() {
    const context = await this.getContext()
    const scope = this.scope.getStore()
    if (!scope.activePage || scope.activePage.isClosed()) {
      scope.activePage = scope.pages.values().next().value ?? this.trackPage(await context.newPage())
    }
    return scope.activePage
  }

  async closeScope(session) {
    await this.run(session, async () => {
      await Promise.all([...session.pages].map(page => page.close().catch(() => {})))
    })
  }

  async pageInfo(page) {
    return { title: await page.title(), url: page.url() }
  }

  async evalJs(expression) {
    const page = await this.getPage()
    return page.evaluate(expression)
  }

  async navigate(url, waitMs = 1200) {
    assertWebUrl(url)
    const page = await this.getPage()
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    const extraWait = Math.min(5000, Math.max(0, Number(waitMs) || 0))
    if (extraWait) await delay(extraWait)
    return this.extractContent({ maxChars: 6000 })
  }

  async readUrl(url) {
    assertWebUrl(url)
    await this.getPage()
    const context = await this.getContext()
    const page = await context.newPage()
    try {
      const response = await page.goto(url, { waitUntil: 'domcontentloaded' })
      if (response && !response.ok()) throw new Error(`Page returned HTTP ${response.status()}.`)
      await page.locator('body').waitFor({ state: 'attached' })
      return await this.extractContent({ includeLinks: true }, page)
    } finally {
      await page.close().catch(() => {})
    }
  }

  async extractContent({ selector, maxChars = 8000, includeLinks = false } = {}, page) {
    const limit = Math.min(20000, Math.max(500, Number(maxChars) || 8000))
    if (!page || page.isClosed()) page = await this.getPage()
    if (selector) await page.locator(selector).first().waitFor({ state: 'attached' })
    return page.evaluate(({ selector, limit, includeLinks }) => {
      const root = selector ? document.querySelector(selector) : document.querySelector('main, article') ?? document.body
      if (!root) throw new Error('Page content is unavailable.')
      const text = (root.innerText || root.textContent || '').replace(/\n{3,}/g, '\n\n').trim()
      const links = includeLinks
        ? [...root.querySelectorAll('a[href]')]
            .map(a => ({ text: (a.innerText || '').trim().slice(0, 80), href: a.href }))
            .filter(link => link.text && /^https?:\/\//i.test(link.href))
            .slice(0, 30)
        : []
      return {
        title: document.title,
        url: location.href,
        truncated: text.length > limit,
        totalChars: text.length,
        text: text.slice(0, limit),
        links,
      }
    }, { selector, limit, includeLinks })
  }

  async searchWeb(query, maxResults = 8) {
    const q = String(query || '').trim()
    if (!q) throw new Error('Search query is required')
    const cap = Math.min(15, Math.max(1, Number(maxResults) || 8))

    // 1. Optional API keys (Tavily / Brave) if configured in .env
    let results = await searchViaTavilyOrBrave(q, cap).catch(() => [])
    let source = results.length ? 'api' : ''

    // 2. Bing RSS search feed (fast, clean XML, works for Thai & English without headless bot-blocks)
    if (!results.length) {
      results = await searchViaBingRss(q, cap).catch(() => [])
      if (results.length) source = 'bing-rss'
    }

    // 3. Headless Chrome Bing web search fallback
    if (!results.length) {
      try {
        const url = `https://www.bing.com/search?q=${encodeURIComponent(q)}`
        const context = await this.getContext()
        const searchPage = await context.newPage()
        let scraped
        try {
          await searchPage.goto(url, { waitUntil: 'domcontentloaded' })
          const items = searchPage.locator('li.b_algo')
          await items.first().waitFor({ timeout: 4000 })
          scraped = await items.evaluateAll((elements, limit) => elements.flatMap(element => {
            const link = element.querySelector('h2 a')
            if (!link?.href) return []
            return [{
              title: (link.innerText || '').trim(),
              url: link.href,
              snippet: (element.querySelector('.b_caption p, p')?.innerText || '').trim(),
            }]
          }).slice(0, limit), cap)
        } finally {
          await searchPage.close().catch(() => {})
        }
        if (Array.isArray(scraped) && scraped.length) {
          results = scraped
          source = 'bing-browser'
        }
      } catch {
        // continue to Wikipedia fallback
      }
    }

    // 4. Wikipedia API fallback (always reliable for Thai & English factual topics)
    if (!results.length) {
      results = await searchViaWikipedia(q, cap).catch(() => [])
      if (results.length) source = 'wikipedia'
    }

    return { query: q, source: source || 'none', count: results.length, results }
  }

  async click({ selector, text } = {}) {
    if (!selector && !text) throw new Error('Provide a CSS selector or visible text.')
    const page = await this.getPage()
    const label = typeof text === 'string' ? text.trim() : ''
    if (!selector && !label) throw new Error('Visible text must not be empty.')
    const target = selector ? page.locator(selector) :
      page.getByRole('button', { name: label }).or(page.getByRole('link', { name: label }))
    const clicked = await target.evaluate(element => ({
      ok: true,
      tag: element.tagName,
      text: (element.innerText || element.value || '').trim().slice(0, 80),
    }), undefined, { timeout: 8000 })
    await target.click()
    return { clicked, page: await this.pageInfo(page) }
  }

  async type({ selector, text, submit = false } = {}) {
    if (!selector) throw new Error('CSS selector is required.')
    const page = await this.getPage()
    const field = page.locator(selector)
    await field.fill(String(text ?? ''))
    if (submit) {
      const submittedForm = await field.evaluate(element => {
        if (element.tagName !== 'TEXTAREA' || !element.form) return false
        HTMLFormElement.prototype.requestSubmit.call(element.form)
        return true
      }, undefined, { timeout: 8000 })
      if (!submittedForm) await field.press('Enter')
    }
    return { typed: true, submitted: Boolean(submit), page: await this.pageInfo(page) }
  }

  async screenshot(fullPage = false) {
    const page = await this.getPage()
    const png = await page.screenshot({ type: 'png', fullPage, timeout: 8000 })
    return { base64: png.toString('base64'), page: await this.pageInfo(page) }
  }

  async manageTabs({ action = 'list', index = 0, url } = {}) {
    const context = await this.getContext()
    const active = await this.getPage()
    const scope = this.scope.getStore()
    if (action === 'new') {
      if (url) assertWebUrl(url)
      const page = await context.newPage()
      try {
        if (url) await page.goto(url, { waitUntil: 'domcontentloaded' })
        const info = await this.pageInfo(page)
        scope.activePage = this.trackPage(page)
        if (!this.pageIds.has(page)) this.pageIds.set(page, String(++this.nextPageId))
        return { action, activeTab: { id: this.pageIds.get(page), ...info } }
      } catch (error) {
        await page.close().catch(() => {})
        throw error
      }
    }
    const pages = [...scope.pages]
    if (action === 'list') {
      const tabs = await Promise.all(pages.map(async (page, index) => ({
        index, active: page === active, ...await this.pageInfo(page),
      })))
      return { action, tabs }
    }
    if (action !== 'switch' && action !== 'close') throw new Error(`Unknown tab action: ${action}`)
    const target = Number.isInteger(index) ? pages[index] : undefined
    if (!target) throw new Error(`Tab index ${index} not found.`)
    const info = await this.pageInfo(target)
    if (action === 'switch') {
      scope.activePage = target
      return { action, activeTab: { index, ...info } }
    }
    await target.close()
    if (target === scope.activePage) scope.activePage = null
    return { action, closed: info }
  }

  async shutdown() {
    this.closing = true
    const context = this.context ?? await this.launchPromise?.catch(() => null)
    await context?.close()
  }
}

const browsers = new Map()
function browserFor(owner) {
  if (!browsers.has(owner)) {
    const profile = owner === 'local' ? PROFILE_DIR : path.join(PROFILE_DIR, 'accounts', owner)
    browsers.set(owner, new BrowserManager(profile))
  }
  return browsers.get(owner)
}

// ============================================================================
// MCP Tool, Resource, and Prompt Definitions
// ============================================================================

const MCP_TOOLS = [
  {
    name: 'browser_search_web',
    description:
      'Search the web in a background headless browser and return structured results (title, URL, snippet). Use this to research live information.',
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query keywords' },
        maxResults: { type: 'number', description: 'Maximum results to return (default 8, max 15)' },
      },
      required: ['query'],
    },
  },
  {
    name: 'browser_read_url',
    description: 'Read text and links from a web URL in a temporary tab without changing the active tab. Use for reading and summarizing sources.',
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: { url: { type: 'string', description: 'Full http:// or https:// URL' } },
      required: ['url'],
    },
  },
  {
    name: 'browser_navigate',
    description:
      'Open a public http/https URL in the background headless browser, wait for JS rendering, and return page title, final URL, and readable text.',
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Full http:// or https:// URL to open' },
        waitMs: { type: 'number', description: 'Extra milliseconds to wait for dynamic JS content (default 1200)' },
      },
      required: ['url'],
    },
  },
  {
    name: 'browser_extract_content',
    description:
      'Extract readable text and optionally hyperlinks from the currently open page or a specific CSS selector.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'Optional CSS selector (e.g. main, article, table)' },
        maxChars: { type: 'number', description: 'Max characters to return (default 8000, max 20000)' },
        includeLinks: { type: 'boolean', description: 'Include extracted hyperlinks from the page' },
      },
    },
  },
  {
    name: 'browser_click',
    description: 'Click a button, link, or interactive element on the current page by CSS selector or visible text.',
    annotations: { readOnlyHint: false, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'CSS selector of the element to click' },
        text: { type: 'string', description: 'Visible text fallback if selector is omitted' },
      },
    },
  },
  {
    name: 'browser_type',
    description: 'Type text into an input or textarea on the current page and optionally submit the form.',
    annotations: { readOnlyHint: false, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'CSS selector of the input/textarea' },
        text: { type: 'string', description: 'Text to type into the field' },
        submit: { type: 'boolean', description: 'Submit the form or press Enter after typing' },
      },
      required: ['selector', 'text'],
    },
  },
  {
    name: 'browser_evaluate',
    description: 'Evaluate a JavaScript expression in the current page context and return the JSON-serializable result.',
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        expression: { type: 'string', description: 'JavaScript expression to evaluate on the active page' },
      },
      required: ['expression'],
    },
  },
  {
    name: 'browser_screenshot',
    description: 'Capture a PNG screenshot of the currently open page in the background browser.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        fullPage: { type: 'boolean', description: 'Capture full scrollable page (default false)' },
      },
    },
  },
  {
    name: 'browser_tabs',
    description: 'List, open, switch, or close tabs in the background headless browser.',
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'new', 'switch', 'close'], description: 'Tab action' },
        index: { type: 'number', description: 'Tab index (for switch/close)' },
        url: { type: 'string', description: 'Optional URL (for new tab)' },
      },
      required: ['action'],
    },
  },
]

const MCP_RESOURCES = [
  {
    uri: 'browser://current/page',
    name: 'Current Background Browser Page',
    description: 'Title, URL, and readable text snapshot of the active headless browser tab.',
    mimeType: 'application/json',
  },
]

const MCP_PROMPTS = [
  {
    name: 'research_topic_live',
    title: 'Research Topic Live on the Web',
    description: 'Search the web with the background browser, open top sources, and build a cited MDE report.',
    arguments: [
      { name: 'topic', description: 'Topic or question to research live', required: true },
      { name: 'format', description: 'Output format (e.g. dashboard, report, slides)', required: false },
    ],
  },
]

// ============================================================================
// MCP Streamable HTTP Server (JSON-RPC 2.0)
// ============================================================================

const sessions = new Map()
const sessionLifetime = 30 * 60_000

function corsHeaders(extra = {}) {
  return {
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id, MCP-Protocol-Version',
    'Access-Control-Expose-Headers': 'Mcp-Session-Id',
    ...extra,
  }
}

const authorize = serviceAccess({
  host: HOST, tokensVar: 'MDE_BROWSER_MCP_TOKENS', originsVar: 'MDE_BROWSER_MCP_ORIGINS', headers: corsHeaders(),
})

function removeSession(id, session) {
  sessions.delete(id)
  void browsers.get(session.owner)?.closeScope(session).catch(() => {})
}

setInterval(() => {
  for (const [id, session] of sessions) {
    if (Date.now() - session.lastUsed > sessionLifetime) removeSession(id, session)
  }
}, 60_000).unref()

function sendJson(res, status, data, extraHeaders = {}) {
  res.writeHead(status, corsHeaders({ 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders }))
  res.end(JSON.stringify(data))
}

async function readJsonBody(req) {
  const chunks = []
  let bytes = 0
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > 1024 * 1024) throw new Error('Request body exceeds 1 MB.')
    chunks.push(chunk)
  }
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Expected a JSON-RPC object.')
  return body
}

async function handleToolCall(browser, name, args = {}) {
  if (name === 'browser_search_web') {
    const data = await browser.searchWeb(args.query, args.maxResults)
    const lines = data.results.map((r, i) => `${i + 1}. **${r.title}**\n   ${r.url}\n   ${r.snippet}`)
    return {
      content: [{ type: 'text', text: lines.length ? lines.join('\n\n') : `No results found for "${data.query}".` }],
      structuredContent: data,
    }
  }
  if (name === 'browser_read_url') {
    const data = await browser.readUrl(args.url)
    return {
      content: [{ type: 'text', text: JSON.stringify(data) }],
      structuredContent: data,
    }
  }
  if (name === 'browser_navigate') {
    const data = await browser.navigate(String(args.url || ''), args.waitMs)
    return {
      content: [{ type: 'text', text: `# ${data.title}\nURL: ${data.url}\n\n${data.text}` }],
      structuredContent: data,
    }
  }
  if (name === 'browser_extract_content') {
    const data = await browser.extractContent(args)
    return {
      content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
      structuredContent: data,
    }
  }
  if (name === 'browser_click') {
    const data = await browser.click(args)
    return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data }
  }
  if (name === 'browser_type') {
    const data = await browser.type(args)
    return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data }
  }
  if (name === 'browser_evaluate') {
    const value = await browser.evalJs(String(args.expression || ''))
    return {
      content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
    }
  }
  if (name === 'browser_screenshot') {
    const { base64, page } = await browser.screenshot(Boolean(args.fullPage))
    return {
      content: [
        { type: 'text', text: `Captured screenshot of "${page.title}" (${page.url})` },
        { type: 'image', mimeType: 'image/png', data: base64 },
      ],
    }
  }
  if (name === 'browser_tabs') {
    const data = await browser.manageTabs(args)
    return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data }
  }
  throw new Error(`Unknown browser MCP tool: ${name}`)
}

const server = http.createServer(async (req, res) => {
  const owner = authorize(req, res)
  if (!owner) return

  const url = new URL(req.url || '/', 'http://localhost')

  if (req.method === 'GET' && url.pathname === '/health') {
    sendJson(res, 200, {
      ok: true,
      name: 'browser-automation-mcp',
      engine: 'playwright',
      chromeFound: Boolean(findChromeExecutable()),
      activeSessions: [...sessions.values()].filter(session => session.owner === owner).length,
    })
    return
  }

  if (url.pathname !== '/mcp') {
    sendJson(res, 404, { error: 'Use /mcp for MCP Streamable HTTP or /health for status.' })
    return
  }

  const sessionId = req.headers['mcp-session-id']
  const existingSession = sessions.get(sessionId)
  const session = existingSession?.owner === owner ? existingSession : undefined
  if (req.method === 'DELETE') {
    if (!session) return sendJson(res, 404, { error: 'MCP session not found.' })
    removeSession(sessionId, session)
    res.writeHead(204, corsHeaders())
    res.end()
    return
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' })
    return
  }

  let body
  try {
    body = await readJsonBody(req)
  } catch {
    sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
    return
  }

  const { id, method, params = {} } = body

  if (method === 'initialize') {
    if ([...sessions.values()].filter(session => session.owner === owner).length >= 128) {
      return sendJson(res, 429, { error: 'Too many open MCP sessions for this account.' })
    }
    const sessionId = randomUUID()
    sessions.set(sessionId, { owner, lastUsed: Date.now(), pages: new Set(), activePage: null })
    sendJson(
      res,
      200,
      {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: PROTOCOL_VERSION,
          serverInfo: { name: 'browser-automation-mcp', version: '1.0.0' },
          capabilities: { tools: {}, resources: {}, prompts: {} },
          instructions:
            'Use browser_search_web to find relevant URLs, then browser_navigate / browser_extract_content to read live JS-rendered pages. Use browser_click and browser_type to interact with web UIs.',
        },
      },
      { 'Mcp-Session-Id': sessionId },
    )
    return
  }

  if (!session) return sendJson(res, 404, { error: 'MCP session not found.' })
  session.lastUsed = Date.now()
  const browser = browserFor(owner)

  if (method === 'notifications/initialized') {
    res.writeHead(202, corsHeaders())
    res.end()
    return
  }

  if (method === 'ping') {
    sendJson(res, 200, { jsonrpc: '2.0', id, result: {} })
    return
  }

  if (method === 'tools/list') {
    sendJson(res, 200, { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } })
    return
  }

  if (method === 'resources/list') {
    sendJson(res, 200, { jsonrpc: '2.0', id, result: { resources: MCP_RESOURCES } })
    return
  }

  if (method === 'prompts/list') {
    sendJson(res, 200, { jsonrpc: '2.0', id, result: { prompts: MCP_PROMPTS } })
    return
  }

  if (method === 'resources/read') {
    try {
      if (params.uri !== 'browser://current/page') {
        throw new Error(`Unknown resource URI: ${params.uri}`)
      }
      const data = await browser.run(session, () => browser.extractContent({ maxChars: 8000, includeLinks: true }))
      sendJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri: params.uri,
              mimeType: 'application/json',
              text: JSON.stringify(data, null, 2),
            },
          ],
        },
      })
    } catch (err) {
      sendJson(res, 200, {
        jsonrpc: '2.0',
        id,
        error: { code: -32000, message: err instanceof Error ? err.message : 'Resource read failed' },
      })
    }
    return
  }

  if (method === 'prompts/get') {
    if (params.name === 'research_topic_live') {
      const topic = params.arguments?.topic || 'latest industry trends'
      const format = params.arguments?.format || 'report'
      const text = `Use browser_search_web to research "${topic}", open the top 2-3 authoritative sources with browser_navigate, extract key facts and numbers, and build a well-cited MDE ${format} with source links.`
      sendJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: {
          description: 'Live web research prompt using Browser Automation MCP',
          messages: [{ role: 'user', content: { type: 'text', text } }],
        },
      })
      return
    }
    sendJson(res, 200, {
      jsonrpc: '2.0',
      id,
      error: { code: -32602, message: `Unknown prompt: ${params.name}` },
    })
    return
  }

  if (method === 'tools/call') {
    try {
      const result = await browser.run(session, () => handleToolCall(browser, params.name, params.arguments || {}))
      sendJson(res, 200, { jsonrpc: '2.0', id, result })
    } catch (err) {
      sendJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: err instanceof Error ? err.message : 'Browser tool failed' }],
        },
      })
    }
    return
  }

  sendJson(res, 200, {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  })
})

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.once(sig, () => {
    server.close()
    void Promise.all([...browsers.values()].map(browser => browser.shutdown())).catch(error => {
      console.error('Could not close the Playwright browser:', error.message)
      process.exitCode = 1
    })
  })
}

server.listen(PORT, HOST, () => {
  const chrome = findChromeExecutable()
  console.log(`MDE Browser Automation MCP listening on http://${HOST}:${server.address().port}/mcp`)
  console.log(chrome ? `Playwright browser: ${chrome}` : 'Warning: Chrome not found; set MDE_CHROME_PATH in .env')
})
