const esbuild = require('esbuild')
const path = require('path')
const __dirname = __dirname

esbuild.build({
  entryPoints: [path.resolve(__dirname, '../src/main.tsx')],
  bundle: true,
  outfile: path.resolve(__dirname, '../Obsidian插件包/_analyze.js'),
  external: ['obsidian'],
  format: 'cjs',
  target: 'es2020',
  treeShaking: false,
  minify: false,
  jsx: 'automatic',
  nodePaths: [path.resolve(__dirname, 'node_modules')],
  loader: { '.css': 'empty' },
  metafile: true,
}).then(result => {
  const inputs = result.metafile.inputs
  const arr = Object.entries(inputs).map(([k, v]) => ({ name: k, bytes: v.bytes }))
  arr.sort((a, b) => b.bytes - a.bytes)
  const total = arr.reduce((s, x) => s + x.bytes, 0)
  console.log('TOTAL INPUT BYTES:', total, '(', (total/1024/1024).toFixed(2), 'MB )')
  console.log('--- TOP 25 by bytes ---')
  for (const x of arr.slice(0, 25)) {
    console.log((x.bytes/1024).toFixed(1).padStart(10), 'KB', x.name)
  }
  // node_modules only
  const nm = arr.filter(x => x.name.includes('node_modules'))
  const nmTotal = nm.reduce((s, x) => s + x.bytes, 0)
  console.log('--- node_modules total:', (nmTotal/1024/1024).toFixed(2), 'MB across', nm.length, 'modules ---')
  console.log('--- TOP 15 node_modules ---')
  for (const x of nm.sort((a,b)=>b.bytes-a.bytes).slice(0,15)) {
    console.log((x.bytes/1024).toFixed(1).padStart(10), 'KB', x.name)
  }
}).catch(e => { console.error(e); process.exit(1) })
