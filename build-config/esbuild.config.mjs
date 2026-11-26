import esbuild from 'esbuild';
import process from 'process';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const prod = process.argv[2] === 'production';

const outDir = path.resolve(__dirname, '../Obsidian插件包');

const config = {
  entryPoints: [path.resolve(__dirname, '../src/main.tsx')],
  bundle: true,
  outfile: path.join(outDir, 'main.js'),
  external: ['obsidian'],
  format: 'cjs',
  target: 'es2020',
  logLevel: 'info',
  sourcemap: prod ? false : 'inline',
  treeShaking: false, // 关闭以彻底避免 usedProductsMap 类局部 const 被 tree-shaking 误删致整页崩溃（本地插件体积可接受）
  minify: prod,
  minifyWhitespace: prod,
  minifyIdentifiers: prod,
  minifySyntax: prod,
  jsx: 'automatic',
  nodePaths: [path.resolve(__dirname, 'node_modules')],
  loader: { '.css': 'empty' },
  drop: prod ? ['debugger'] : [], // 保留 console（error/warn）：避免代码把 console 当值取时生产环境变 undefined→运行时崩溃
  define: {
    // 关键：让 React 走 production 构建（否则默认 development，react-dom 多 1MB 且带 dev 警告）
    'process.env.NODE_ENV': prod ? '"production"' : '"development"',
  },
};

if (prod) {
  await esbuild.build(config);
  const fs = await import('fs');
  fs.copyFileSync(path.resolve(__dirname, '../src/styles.css'), path.join(outDir, 'styles.css'));
  // 自动打日期版本号 YYYY.MM.DD（开发中按天迭代，避免版本号长期失步）
  const t = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const dateVer = `${t.getFullYear()}.${p(t.getMonth() + 1)}.${p(t.getDate())}`;
  const manifestPath = path.resolve(__dirname, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.version = dateVer;
  // 同时写回源：另两个插件早就这么做了，本插件以前只写产物，导致源停在旧版本越走越远。
  const manifestText = JSON.stringify(manifest, null, '\t') + '\n';
  fs.writeFileSync(manifestPath, manifestText);
  fs.writeFileSync(path.join(outDir, 'manifest.json'), manifestText);
  const versionsPath = path.resolve(__dirname, 'versions.json');
  let versions = {};
  if (fs.existsSync(versionsPath)) {
    try { versions = JSON.parse(fs.readFileSync(versionsPath, 'utf8')); } catch {}
  }
  versions[dateVer] = manifest.minAppVersion;
  const versionsText = JSON.stringify(versions, null, '\t') + '\n';
  fs.writeFileSync(versionsPath, versionsText);
  fs.writeFileSync(path.join(outDir, 'versions.json'), versionsText);
  console.log('✅ 生产构建完成 → Obsidian插件包/ (version ' + dateVer + ')');
} else {
  const ctx = await esbuild.context(config);
  await ctx.watch();
  console.log('👀 开发模式 - 监听文件变化中...');
}
