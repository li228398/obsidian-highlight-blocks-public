/**
 * 冻土节奏预设（设置收敛 2026-10-16）
 *
 * 日常设置把四层滑块压成一个「慢 / 中 / 快」下拉，靠 `matchGlacierSinkPreset` 反查当前
 * 落在哪一档。这里锁两件事：
 *   ① 默认配置必须落在 `normal`（否则用户一打开设置就显示「自定义」，等于没简化）；
 *   ② 三档之间互不可混，手工调过的数字必须落到 `custom`（否则下拉会把用户的值覆盖掉）。
 */
import {
  GLACIER_SINK_PRESETS,
  GLACIER_SINK_DEFAULT,
  matchGlacierSinkPreset,
  resolveGlacierSinkDays,
} from '../../src/components/MemoryEcoView/constants'

describe('冻土节奏预设', () => {
  it('默认四层阈值落在 normal 档', () => {
    expect(matchGlacierSinkPreset(resolveGlacierSinkDays(null))).toBe('normal')
    expect(matchGlacierSinkPreset(resolveGlacierSinkDays(GLACIER_SINK_DEFAULT))).toBe('normal')
  })

  it('三档各自能被反查命中，且互不串档', () => {
    const keys = Object.keys(GLACIER_SINK_PRESETS) as Array<keyof typeof GLACIER_SINK_PRESETS>
    expect(keys).toEqual(['slow', 'normal', 'fast'])
    for (const key of keys) {
      const days = { ...GLACIER_SINK_PRESETS[key].days }
      expect(matchGlacierSinkPreset(days)).toBe(key)
      expect(resolveGlacierSinkDays(days)).toEqual(days)
    }
  })

  it('手工改过的数字判为 custom，不会被下拉误判成某一档', () => {
    expect(matchGlacierSinkPreset({ shallow: 31, mid: 60, deep: 120, bottom: 180 })).toBe('custom')
    expect(matchGlacierSinkPreset({ shallow: 30, mid: 60, deep: 120, bottom: 181 })).toBe('custom')
  })

  it('三档都满足递增约束（预设不能构造出自相矛盾的配置）', () => {
    for (const key of Object.keys(GLACIER_SINK_PRESETS) as Array<keyof typeof GLACIER_SINK_PRESETS>) {
      const d = GLACIER_SINK_PRESETS[key].days
      expect(d.shallow).toBeLessThan(d.mid)
      expect(d.mid).toBeLessThan(d.deep)
      expect(d.deep).toBeLessThan(d.bottom)
    }
  })

  // 2026-10-24 机器审查第 2 轮补：锁死三档的精确数值（与人工测试清单第 6 步口径一致）。
  // 此前只测结构不测数值——有人改了一个数字，测试全绿但清单口径已漂移。
  it('三档精确数值与清单口径一致（慢 45/90/180/270 · 中 30/60/120/180 · 快 14/30/60/90）', () => {
    expect(GLACIER_SINK_PRESETS.slow.days).toEqual({ shallow: 45, mid: 90, deep: 180, bottom: 270 })
    expect(GLACIER_SINK_PRESETS.normal.days).toEqual({ shallow: 30, mid: 60, deep: 120, bottom: 180 })
    expect(GLACIER_SINK_PRESETS.fast.days).toEqual({ shallow: 14, mid: 30, deep: 60, bottom: 90 })
  })
})
