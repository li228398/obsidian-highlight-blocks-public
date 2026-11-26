/**
 * RH1 / RH2 / RH4（2026-11-20 第二轮）锚点归属校验
 *
 * 用户核心担心："文档和视图双向同步造成的错位或者幽灵块，例如污染文档"
 * 这里把"孤儿锚点"固定成机器事实：callout 头被删、只剩 ^id 时，
 * 该块必须被判为不存活，且写回必须被闸门拦住。
 */
import {
	anchorOwnership,
	hasOwnedAnchor,
	findOwnedAnchor,
	countStrictAnchors,
	countStrictAnchorsForId,
	calloutDepth,
} from "../../src/core/anchorGuard";
import { findCalloutRangeInFile } from "../../src/services/scanService";

const lines = (s: string) => s.split("\n");

describe("anchorOwnership · 正常块", () => {
	it("callout 头 + 锚点同层 → 有主，返回 callout 起始行", () => {
		const doc = lines(["> [!highlight-a]", "> A", "> ^a"].join("\n"));
		const r = anchorOwnership(doc, 2, "a");
		expect(r.ok).toBe(true);
		expect(r.calloutStart).toBe(0);
		expect(r.reason).toBe("ok");
	});

	it("锚点不在引用块内（没有 > 前缀）→ not-anchor", () => {
		const doc = lines(["^a"].join("\n"));
		expect(anchorOwnership(doc, 0, "a").reason).toBe("not-anchor");
	});

	it("只有锚点、上面没有任何 callout → no-callout", () => {
		const doc = lines(["> 普通引用", "> ^a"].join("\n"));
		expect(anchorOwnership(doc, 1, "a").reason).toBe("no-callout");
	});
});

describe("anchorOwnership · 幽灵块（B-1）", () => {
	const ghost = lines(["> [!highlight-a]", "> A", "> ^a", "", "> ^b"].join("\n"));

	it("callout 头被删的孤儿锚点不算存活", () => {
		expect(hasOwnedAnchor(ghost, "b")).toBe(false);
		expect(findOwnedAnchor(ghost, "b")).toBe(-1);
		const r = anchorOwnership(ghost, 4, "b");
		expect(r.ok).toBe(false);
		expect(r.reason).toBe("foreign-anchor-between");
	});

	it("同一条 callout 里两个锚点，第二个不算存活", () => {
		const doc = lines(["> [!highlight-a]", "> A", "> ^a", "> ^b"].join("\n"));
		expect(hasOwnedAnchor(doc, "a")).toBe(true);
		expect(hasOwnedAnchor(doc, "b")).toBe(false);
	});

	it("正常块不受影响（a 仍然存活）", () => {
		expect(hasOwnedAnchor(ghost, "a")).toBe(true);
	});
});

describe("calloutDepth / 嵌套", () => {
	const nested = lines(
		["> [!highlight-outer]", "> outer", "> > [!highlight-sub]", "> > sub", "> > ^sub", "> ^outer"].join("\n"),
	);

	it("深度按 > 层数计算", () => {
		expect(calloutDepth("> [!highlight-a]")).toBe(1);
		expect(calloutDepth("> > [!highlight-sub]")).toBe(2);
		expect(calloutDepth("普通文本")).toBe(0);
	});

	it("内层锚点归属内层 callout", () => {
		const r = anchorOwnership(nested, 4, "sub");
		expect(r.ok).toBe(true);
		expect(r.calloutStart).toBe(2);
	});

	it("外层锚点跳过嵌套子块，仍归属外层 callout（RH4）", () => {
		const r = anchorOwnership(nested, 5, "outer");
		expect(r.ok).toBe(true);
		expect(r.calloutStart).toBe(0);
		const range = findCalloutRangeInFile(nested, "outer");
		expect(range.calloutStart).toBe(0);
	});
});

describe("countStrictAnchors · 写回闸门口径（RH2）", () => {
	it("正常 callout 区间内恰好 1 个锚点", () => {
		const doc = lines(["> [!highlight-a]", "> A", "> ^a"].join("\n"));
		expect(countStrictAnchors(doc, 0, 2)).toBe(1);
	});

	it("孤儿场景下按错误范围替换会数出 2 个 → 应中止", () => {
		const doc = lines(["> [!highlight-a]", "> A", "> ^a", "", "> ^b"].join("\n"));
		// 旧的宽松回溯会给出 start=0 / end=4
		expect(countStrictAnchors(doc, 0, 4)).toBe(2);
	});
});

/**
 * 历史宽松格式：老版本写盘时锚点直接顶格，没有 `>` 前缀。
 * 存活口径仍严格（这类锚点自身不算"有主"），但**统计与区间归属不能把它当不存在**，
 * 否则区间里夹着的旧锚点会被无视 → 写回/清理按错误范围动手。
 */
describe("历史宽松格式（锚点行无 > 前缀）", () => {
	it("无前缀锚点自身仍判 not-anchor（存活口径不放宽）", () => {
		const doc = lines(["> [!highlight-a]", "> A", "^a"].join("\n"));
		expect(anchorOwnership(doc, 2, "a").reason).toBe("not-anchor");
	});

	it("区间内夹带无前缀锚点 → 视为同层，判 foreign-anchor-between", () => {
		const doc = lines(["> [!highlight-a]", "> A", "^b", "> ^a"].join("\n"));
		const r = anchorOwnership(doc, 3, "a");
		expect(r.ok).toBe(false);
		expect(r.reason).toBe("foreign-anchor-between");
	});

	it("按同层计数时把无前缀锚点算进来（写回闸门才数得出 1 个）", () => {
		const doc = lines(["> [!highlight-a]", "> A", "^a"].join("\n"));
		expect(countStrictAnchors(doc, 0, 2, 1)).toBe(1);
		// 不传 depth 时口径不变：区间内锚点全统计
		expect(countStrictAnchors(doc, 0, 2)).toBe(1);
	});
});

describe("countStrictAnchorsForId · 同文件重复 ID 检测", () => {
	it("同一 id 出现两次要数出 2（删除闸门据此中止）", () => {
		const doc = lines([
			"> [!highlight-a]",
			"> A",
			"> ^a",
			"",
			"> [!highlight-b]",
			"> B",
			"> ^b",
			"",
			"> ^a",
		].join("\n"));
		expect(countStrictAnchorsForId(doc, "a")).toBe(2);
		expect(countStrictAnchorsForId(doc, "b")).toBe(1);
	});

	it("正文行尾的宽松写法不算重复（避免误报）", () => {
		const doc = lines(["> [!highlight-a]", "> 正文 ^hl-a", "> ^hl-a"].join("\n"));
		expect(countStrictAnchorsForId(doc, "hl-a")).toBe(1);
	});
});
