#!/usr/bin/env node
/**
 * 版本同步 / 递增脚本（package.json 的 release 系列脚本依赖它）。
 *
 * 唯一版本源 = build-config/manifest.json（Obsidian 实际读取的文件）。
 * 历史问题：package.json(1.0.9) / version-info.json(1.0.7) / manifest.json(1.1.0) 三处漂移，
 * 原因就是本脚本缺失、只能手工维护。这里统一以 manifest 为准自动同步。
 *
 * 用法：
 *   node scripts/version-save.js                  # 仅同步（不动 manifest 版本，把其它文件刷成一致）
 *   node scripts/version-save.js --patch          # 递增修订号后同步
 *   node scripts/version-save.js --minor          # 递增次版本号后同步
 *   node scripts/version-save.js --major          # 递增主版本号后同步
 *   node scripts/version-save.js --patch --desc "本次修复说明"   # 同时写入发布说明
 *   node scripts/version-save.js --set 0.9.0       # 直接设定版本号（用于回滚/重编号）后同步
 */
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..') // build-config
const OUT_DIR = path.resolve(ROOT, '..', 'Obsidian插件包')

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'))
}

function writeJson(p, obj) {
  fs.writeFileSync(p, JSON.stringify(obj, null, 2) + '\n', 'utf8')
}

function bump(v, level) {
  const m = SEMVER.exec(String(v || '').trim())
  if (!m) throw new Error('版本号不是 x.y.z 格式: ' + v)
  const major = Number(m[1])
  const minor = Number(m[2])
  const patch = Number(m[3])
  if (level === 'major') return `${major + 1}.0.0`
  if (level === 'minor') return `${major}.${minor + 1}.0`
  return `${major}.${minor}.${patch + 1}`
}

function takeDesc() {
  const i = process.argv.indexOf('--desc')
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1]
  return null
}

function takeSet() {
  const i = process.argv.indexOf('--set')
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1]
  return null
}

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/

function main() {
  const argv = process.argv.slice(2)
  const level = argv.includes('--patch')
    ? 'patch'
    : argv.includes('--minor')
      ? 'minor'
      : argv.includes('--major')
        ? 'major'
        : null
  const setVer = takeSet()
  const descArg = takeDesc()

  const manifestPath = path.join(ROOT, 'manifest.json')
  if (!fs.existsSync(manifestPath)) throw new Error('缺少 manifest.json: ' + manifestPath)
  const manifest = readJson(manifestPath)

  const oldVersion = manifest.version
  if (setVer && !SEMVER.test(String(setVer).trim())) {
    throw new Error('版本号不是 x.y.z 格式: ' + setVer)
  }
  const isVersionChange = !!(setVer || level)
  const newVersion = setVer ? String(setVer).trim() : (level ? bump(oldVersion, level) : oldVersion)

  if (isVersionChange) {
    manifest.version = newVersion
    writeJson(manifestPath, manifest)
  }

  // 1) package.json
  const pkgPath = path.join(ROOT, 'package.json')
  if (fs.existsSync(pkgPath)) {
    const pkg = readJson(pkgPath)
    if (pkg.version !== newVersion) {
      pkg.version = newVersion
      writeJson(pkgPath, pkg)
    }
  }

  // 2) version-info.json（发布元数据：版本 + 最低 App 版本 + 发布日期 + 说明）
  const viPath = path.join(ROOT, 'version-info.json')
  const vi = fs.existsSync(viPath) ? readJson(viPath) : {}
  const nextVi = {
    version: newVersion,
    minAppVersion: manifest.minAppVersion || vi.minAppVersion || '1.8.10',
    releaseDate: isVersionChange ? new Date().toISOString().slice(0, 10) : (vi.releaseDate || ''),
    description: descArg !== null ? descArg : (vi.description || ''),
  }
  writeJson(viPath, nextVi)

  // 3) versions.json（Obsidian 版本 → 最低 App 版本映射，缺项会导致更新检查失败）
  const vsPath = path.join(ROOT, 'versions.json')
  const vs = fs.existsSync(vsPath) ? readJson(vsPath) : {}
  vs[newVersion] = manifest.minAppVersion || '1.8.10'
  writeJson(vsPath, vs)

  // 4) 同步到产物目录，避免 Obsidian插件包 里的 manifest 与源码不一致
  if (fs.existsSync(OUT_DIR)) {
    writeJson(path.join(OUT_DIR, 'manifest.json'), manifest)
    writeJson(path.join(OUT_DIR, 'versions.json'), vs)
  }

  if (isVersionChange) {
    console.log(`✅ 版本 ${oldVersion} → ${newVersion}；已同步 manifest / package.json / version-info / versions / Obsidian插件包`)
    if (descArg === null) {
      console.log('⚠️  未传 --desc，version-info.json 的 description 保持原样，请确认它描述的是本次发布')
    }
  } else {
    console.log(`✅ 已把 manifest 版本 ${newVersion} 同步到 package.json / version-info / versions / Obsidian插件包`)
  }
}

try {
  main()
} catch (e) {
  console.error('❌ version-save 失败: ' + (e && e.stack ? e.stack : String(e)))
  process.exit(1)
}
