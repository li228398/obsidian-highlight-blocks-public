'use strict'
const fs = require('fs')
const path = require('path')

const BASE = 'D:\\A总和插件开发仓库'
const REPO = 'D:\\A总和插件开发仓库\\腾讯开发高亮块插件'

const targets = {
  hl: path.join(REPO, '高亮块插件仓库'),
  change: path.join(BASE, '腾讯开发新仓库变动插件', 'GIT仓库'),
  outline: path.join(BASE, 'obsidian 大纲', 'heading-duplicate-detector'),
}

const DEST = 'D:\\A总和插件开发仓库\\插件源码整合'
const destNames = { hl: '高亮块插件仓库', change: '新仓库变动插件', outline: '大纲重复检测' }

const abnormal = [
  path.join(BASE, '腾讯开发新仓库变动插件', "{console.log('OK"),
  path.join(BASE, '腾讯开发新仓库变动插件', '~O(n)，大仓库等待大幅缩短 & echo COMMITTED'),
  path.join(BASE, '腾讯开发新仓库变动插件', '0))'),
  path.join(BASE, '腾讯开发新仓库变动插件', '200文件跳过)+'),
  path.join(BASE, '腾讯开发新仓库变动插件', 'attrib.log'),
  path.join(BASE, '腾讯开发新仓库变动插件', 'COMMIT_MSG_TMP.txt'),
]

console.log('cwd =', process.cwd())
console.log('\n=== 待清理异常文件（仅列出，不删除） ===')
for (const f of abnormal) {
  console.log((fs.existsSync(f) ? '[存在] ' : '[缺失] ') + f)
}

console.log('\n=== 待移动源目录 ===')
for (const k of Object.keys(targets)) {
  console.log((fs.existsSync(targets[k]) ? '[存在] ' : '[缺失] ') + targets[k] + '  ->  ' + path.join(DEST, destNames[k]))
}

console.log('\n=== git 仓库根探测 ===')
for (const k of Object.keys(targets)) {
  const git = path.join(targets[k], '.git')
  console.log(k + ' .git: ' + (fs.existsSync(git) ? 'YES' : 'NO'))
}
console.log('\n目标父目录 DEST 是否存在:', fs.existsSync(DEST))
console.log('DRY_RUN_DONE')
