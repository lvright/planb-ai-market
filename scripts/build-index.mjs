#!/usr/bin/env node
/* 从 GitHub Releases 生成 iuniva 市场索引（planb-ai-market/v1）。
 *
 * 每个插件仓库的每个 Release 需要附带 market-entry.json（由插件发布工作流生成）。
 * 用法：
 *   GITHUB_TOKEN=... node scripts/build-index.mjs --config plugins.json --out public/index.json
 */
import fs from 'node:fs'
import path from 'node:path'

const SCHEMA = 'planb-ai-market/v1'
const DEFAULT_API = 'https://api.github.com'

function arg(name, fallback = '') {
  const index = process.argv.indexOf('--' + name)
  if (index === -1) return fallback
  const value = process.argv[index + 1]
  return value && !value.startsWith('--') ? value : fallback
}

function fail(message) {
  console.error('build-index: ' + message)
  process.exit(1)
}

function parseVersion(value) {
  return String(value).split('-')[0].split('.').map((part) => {
    const number = Number.parseInt(part, 10)
    return Number.isFinite(number) ? number : 0
  })
}

function compareVersions(left, right) {
  const a = parseVersion(left)
  const b = parseVersion(right)
  const length = Math.max(a.length, b.length)
  for (let index = 0; index < length; index += 1) {
    const diff = (a[index] ?? 0) - (b[index] ?? 0)
    if (diff !== 0) return diff > 0 ? 1 : -1
  }
  return 0
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    fail('无法读取 JSON ' + file + '：' + String(error instanceof Error ? error.message : error))
  }
}

function text(value, fallback = '') {
  return typeof value === 'string' ? value.trim() : fallback
}

function normalizeEntry(raw, repo) {
  if (!raw || typeof raw !== 'object') throw new Error(repo + '：market-entry.json 不是对象')
  const id = text(raw.id)
  const name = text(raw.name)
  const version = text(raw.version)
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(id)) throw new Error(repo + '：market-entry.json 的 id 无效')
  if (!name) throw new Error(repo + '：market-entry.json 缺少 name')
  if (!version) throw new Error(repo + '：market-entry.json 缺少 version')
  const source = raw.source
  if (!source || typeof source !== 'object' || source.type !== 'tarball') {
    throw new Error(repo + '：market-entry.json 的 source.type 必须是 tarball')
  }
  const url = text(source.url)
  const sha256 = text(source.sha256).toLowerCase()
  if (!/^https:\/\//.test(url)) throw new Error(repo + '：source.url 必须是 https')
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error(repo + '：source.sha256 必须是 64 位十六进制')
  const categories = Array.isArray(raw.categories)
    ? raw.categories.map((item) => text(item)).filter(Boolean).slice(0, 8)
    : []
  return {
    id,
    name,
    displayName: text(raw.displayName) || name,
    description: text(raw.description),
    version,
    author: text(raw.author) || undefined,
    homepage: text(raw.homepage) || undefined,
    icon: text(raw.icon) || undefined,
    accent: text(raw.accent) || undefined,
    categories,
    minHostVersion: text(raw.minHostVersion) || undefined,
    publishedAt: text(raw.publishedAt) || undefined,
    source: { type: 'tarball', url, sha256 },
  }
}

async function githubJson(api, token, url, what) {
  const response = await fetch(url, {
    headers: {
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'planb-ai-market',
      ...(token ? { authorization: 'Bearer ' + token } : {}),
    },
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw new Error(what + '：GitHub API ' + response.status)
  return response.json()
}

async function downloadJson(url, token) {
  const response = await fetch(url, {
    headers: {
      accept: 'application/json',
      'user-agent': 'planb-ai-market',
      ...(token ? { authorization: 'Bearer ' + token } : {}),
    },
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw new Error('下载 market-entry.json：HTTP ' + response.status)
  return response.json()
}

const configFile = path.resolve(arg('config', 'plugins.json'))
const outFile = path.resolve(arg('out', 'public/index.json'))
const api = (arg('api', process.env.GITHUB_API || DEFAULT_API)).replace(/\/$/, '')
const token = arg('token', process.env.GITHUB_TOKEN || '')
const marketName = arg('name', 'iuniva 插件市场')
const includePrerelease = process.argv.includes('--include-prerelease')

if (!fs.existsSync(configFile)) fail('配置文件不存在：' + configFile)
const config = readJson(configFile)
if (!config || !Array.isArray(config.plugins)) fail('plugins.json 需要 plugins 数组')
if (config.exclude !== undefined && !Array.isArray(config.exclude)) fail('plugins.json 的 exclude 需要数组')
const excluded = new Set()
for (const item of config.exclude ?? []) {
  const id = text(item)
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(id)) fail('plugins.json 的 exclude 存在无效插件 id：' + id)
  excluded.add(id)
}
if (!token) console.warn('build-index: 未提供 GITHUB_TOKEN，将使用匿名限流（60 次/小时）')

const byId = new Map()
for (const item of config.plugins) {
  if (!item || typeof item !== 'object') fail('plugins.json 存在非对象条目')
  const repo = text(item.repo)
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) fail('仓库格式应为 owner/repo：' + repo)
  const expectedId = text(item.id)
  let releases
  try {
    releases = await githubJson(api, token, api + '/repos/' + repo + '/releases?per_page=100', repo)
  } catch (error) {
    fail(String(error instanceof Error ? error.message : error))
  }
  if (!Array.isArray(releases)) fail(repo + '：无法读取 Release 列表')
  let found = 0
  for (const release of releases) {
    if (!release || release.draft === true || (!includePrerelease && release.prerelease === true)) continue
    const assets = Array.isArray(release.assets) ? release.assets : []
    const manifest = assets.find((asset) => asset && asset.name === 'market-entry.json')
    if (!manifest) continue
    let entry
    try {
      entry = normalizeEntry(await downloadJson(manifest.browser_download_url, token), repo)
    } catch (error) {
      fail(repo + '@' + (release.tag_name || '?') + '：' + String(error instanceof Error ? error.message : error))
    }
    if (expectedId && entry.id !== expectedId) fail(repo + '：market-entry.json 的 id 为 ' + entry.id + '，配置要求 ' + expectedId)
    if (excluded.has(entry.id)) {
      console.log('  skip ' + entry.id + '：' + (release.tag_name || '?') + '（plugins.json exclude）')
      continue
    }
    const tagVersion = String(release.tag_name || '').match(/-v(.+)$/)?.[1] ?? String(release.tag_name || '').replace(/^v/, '')
    if (tagVersion && tagVersion !== entry.version) {
      console.warn('build-index: ' + repo + ' 的 tag ' + release.tag_name + ' 与版本 ' + entry.version + ' 不一致')
    }
    const group = byId.get(entry.id)
    if (group && group.repo !== repo) fail('插件 id 重复：' + entry.id + '（' + group.repo + ' 与 ' + repo + '）')
    if (group) group.versions.push(entry)
    else byId.set(entry.id, { repo, versions: [entry] })
    found += 1
  }
  if (!found) console.warn('build-index: ' + repo + ' 没有可用的 market-entry.json Release，已跳过')
}

for (const [id, group] of byId) {
  group.versions.sort((a, b) => compareVersions(b.version, a.version))
  console.log('  ok   ' + id + '：' + group.versions.map((version) => version.version).join(', '))
}

const plugins = Array.from(byId.entries()).map(([id, { versions }]) => {
  const latest = versions[0]
  return {
    id,
    name: latest.name,
    displayName: latest.displayName,
    description: latest.description,
    version: latest.version,
    ...(latest.author ? { author: latest.author } : {}),
    ...(latest.homepage ? { homepage: latest.homepage } : {}),
    ...(latest.icon ? { icon: latest.icon } : {}),
    ...(latest.accent ? { accent: latest.accent } : {}),
    categories: latest.categories,
    ...(latest.minHostVersion ? { minHostVersion: latest.minHostVersion } : {}),
    source: latest.source,
    versions: versions.map((version) => ({
      version: version.version,
      source: version.source,
      ...(version.minHostVersion ? { minHostVersion: version.minHostVersion } : {}),
      ...(version.publishedAt ? { publishedAt: version.publishedAt } : {}),
    })),
  }
})
plugins.sort((a, b) => a.displayName.localeCompare(b.displayName, 'zh-CN'))

fs.mkdirSync(path.dirname(outFile), { recursive: true })
const index = { schema: SCHEMA, name: marketName, updatedAt: new Date().toISOString(), plugins }
fs.writeFileSync(outFile, JSON.stringify(index, null, 2) + '\n', 'utf8')
console.log('\nbuild-index: ' + plugins.length + ' 个插件 → ' + path.relative(process.cwd(), outFile))
