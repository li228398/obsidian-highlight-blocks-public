// H9（2026-10-15）：插件数据目录里的 `*.bak-<时间戳>` 归档治理。
//
// 背景：历史上每次写盘前的备份都生成一份 `<原名>.bak-<Date.now()>`，只增不减。
// 2026-10-15 实测桌面测试库：`analytics-data.json.bak-*` 3 份共 920KB，
// 而主文件本身才 463KB —— 备份比正主大，且当前源码已不再生成这类时间戳备份（旧版遗留）。
//
// 策略（零破坏）：**移入 trash/ 而不是删除**，且按「同一个主文件」分组各保留最近 N 份。
// 不带时间戳的 `.bak`（如 blocks-cache.json.bak，迁移回滚基线）**完全不动** —— 它是回滚基准。
import { Plugin } from 'obsidian';
import { AtomicFileWriter } from './fileUtils';
import { recordDiagnostic } from '../services/diagnosticService';
import { swallow } from '../utils/swallow'

/** 每个主文件保留最近几份时间戳备份 */
const BAK_KEEP_PER_FILE = 3;
const TRASH_DIR = 'trash';

interface BakFile {
  path: string;
  base: string;
  ts: number;
}

/** 仅匹配 `<名字>.bak-<6位以上数字>`；无时间戳的 `.bak` 返回 null（不动） */
function parseBak(path: string): BakFile | null {
  const name = path.substring(path.lastIndexOf('/') + 1);
  const m = /^(.+)\.bak-(\d{6,})$/.exec(name);
  if (!m) return null;
  return { path, base: m[1], ts: Number(m[2]) };
}

/**
 * 归档多余的时间戳备份到 `<插件数据目录>/trash/`。
 * - 幂等：已归档过的（不在根目录了）自然不再命中。
 * - 失败静默：这是锦上添花的清理，绝不能影响启动。
 * @returns 实际移入 trash 的份数
 */
export async function pruneTimestampedBackups(
  plugin: Plugin,
  writer: AtomicFileWriter,
  keep = BAK_KEEP_PER_FILE,
): Promise<number> {
  try {
    const dir = writer.getPluginDataPath();
    let listed: { files: string[]; folders: string[] };
    try {
      listed = await plugin.app.vault.adapter.list(dir);
    } catch {
      return 0;
    }

    const baks: BakFile[] = [];
    for (const p of listed.files) {
      const b = parseBak(p);
      if (b) baks.push(b);
    }
    if (baks.length === 0) return 0;

    // 按主文件分组（analytics-data.json / dynamic-data.json 各算一组）
    const byBase = new Map<string, BakFile[]>();
    for (const b of baks) {
      const arr = byBase.get(b.base);
      if (arr) arr.push(b); else byBase.set(b.base, [b]);
    }

    const toMove: BakFile[] = [];
    for (const arr of byBase.values()) {
      arr.sort((a, b) => b.ts - a.ts); // 新的在前
      if (arr.length > keep) toMove.push(...arr.slice(keep));
    }
    if (toMove.length === 0) return 0;

    const trash = `${dir}/${TRASH_DIR}`;
    await writer.ensureDirectory(trash);

    let moved = 0;
    for (const f of toMove) {
      const name = f.path.substring(f.path.lastIndexOf('/') + 1);
      const target = `${trash}/${name}`;
      try {
        // 目标已存在（同名备份）时不覆盖：改名加时间戳后缀，避免两份互相顶掉
        const dst = (await writer.exists(target)) ? `${trash}/${name}.${f.ts}` : target;
        await writer.renameFile(f.path, dst);
        moved++;
      } catch (e) {
        /* 单份失败不影响其余 */
        swallow('cache/bakJanitor:silent', e)
      }
    }

    if (moved > 0) {
      recordDiagnostic(
        'warn',
        `[H9] 旧备份归档：${moved} 份 .bak-<时间戳> 已移入 ${TRASH_DIR}/（每个主文件保留最近 ${keep} 份；未删除）`,
      );
    }
    return moved;
  } catch {
    return 0;
  }
}
