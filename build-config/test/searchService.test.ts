import { SearchIndex } from '../../src/services/searchService';
import { HighlightBlock } from '../../src/types';

function mkBlock(id: string, over: Partial<HighlightBlock> = {}): HighlightBlock {
  return {
    id,
    content: '',
    title: '',
    tags: [],
    theme: '',
    filePath: 'a.md',
    ...over
  } as HighlightBlock;
}

describe('searchService.SearchIndex', () => {
  describe('buildIndex / search 基本', () => {
    it('空输入不崩溃，search 返回空', () => {
      const idx = new SearchIndex();
      idx.buildIndex([]);
      expect(idx.search('anything')).toEqual([]);
      expect(idx.getAllBlocks()).toEqual([]);
    });

    it('空查询返回全部块（保持 buildIndex 顺序的快照）', () => {
      const idx = new SearchIndex();
      const blocks = [mkBlock('hl-1', { content: 'alpha' }), mkBlock('hl-2', { content: 'beta' })];
      idx.buildIndex(blocks);
      expect(idx.search('').length).toBe(2);
    });

    it('按内容命中返回对应块', () => {
      const idx = new SearchIndex();
      idx.buildIndex([
        mkBlock('hl-1', { content: '人工智能很有趣' }),
        mkBlock('hl-2', { content: '今天天气不错' })
      ]);
      const r = idx.search('人工智能');
      expect(r.map(b => b.id)).toEqual(['hl-1']);
    });

    it('标题权重高于正文（同块不同字段，标题命中排前）', () => {
      const idx = new SearchIndex();
      idx.buildIndex([
        mkBlock('hl-1', { content: '正文主题词' }),
        mkBlock('hl-2', { title: '标题主题词', content: '其他' })
      ]);
      // 各自独有词，分别搜索，确认索引区分字段
      expect(idx.search('正文主题词').map(b => b.id)).toEqual(['hl-1']);
      expect(idx.search('标题主题词').map(b => b.id)).toEqual(['hl-2']);
    });

    it('同一词命中时，标题权重(5)高于正文(3)使标题块排前', () => {
      const idx = new SearchIndex();
      // hl-1 仅正文含"苹果"×1（score 3）；hl-2 标题含"苹果"（score 5，且正文另含"香蕉"不干扰）
      idx.buildIndex([
        mkBlock('hl-1', { content: '苹果' }),
        mkBlock('hl-2', { title: '苹果', content: '香蕉' })
      ]);
      const r = idx.search('苹果');
      expect(r[0].id).toBe('hl-2');
    });

    it('标签参与索引', () => {
      const idx = new SearchIndex();
      idx.buildIndex([mkBlock('hl-1', { content: 'x', tags: ['阅读'] })]);
      expect(idx.search('阅读').map(b => b.id)).toEqual(['hl-1']);
    });
  });

  describe('matchMode 并集/交集', () => {
    const blocks = [
      mkBlock('hl-1', { content: '机器学习 深度学习' }),
      mkBlock('hl-2', { content: '机器学习 统计' }),
      mkBlock('hl-3', { content: '烹饪 美食' })
    ];

    it('union 任一命中即纳入', () => {
      const idx = new SearchIndex();
      idx.buildIndex(blocks);
      const r = idx.search('深度学习 烹饪', 'union');
      expect(r.map(b => b.id).sort()).toEqual(['hl-1', 'hl-3']);
    });

    it('intersection 必须同时命中', () => {
      const idx = new SearchIndex();
      idx.buildIndex(blocks);
      const r = idx.search('机器学习 深度学习', 'intersection');
      expect(r.map(b => b.id)).toEqual(['hl-1']); // 仅 hl-1 同时含两词
    });

    it('intersection 无共同命中返回空', () => {
      const idx = new SearchIndex();
      idx.buildIndex(blocks);
      expect(idx.search('机器学习 烹饪', 'intersection')).toEqual([]);
    });
  });

  describe('停用词', () => {
    it('忽略中文/英文停用词', () => {
      const idx = new SearchIndex();
      idx.buildIndex([mkBlock('hl-1', { content: '我们 的 方法 the' })]);
      // 这些词不应建立索引；搜它们返回空
      expect(idx.search('我们')).toEqual([]);
      expect(idx.search('the')).toEqual([]);
    });
  });

  describe('增量维护 add/update/remove', () => {
    it('addBlock 后新词可搜', () => {
      const idx = new SearchIndex();
      idx.buildIndex([mkBlock('hl-1', { content: 'old' })]);
      idx.addBlock(mkBlock('hl-2', { content: 'newterm' }));
      expect(idx.search('newterm').map(b => b.id)).toEqual(['hl-2']);
    });

    it('updateBlock 替换旧索引（词不再命中旧词）', () => {
      const idx = new SearchIndex();
      idx.buildIndex([mkBlock('hl-1', { content: 'before' })]);
      idx.updateBlock(mkBlock('hl-1', { content: 'after' }));
      expect(idx.search('before')).toEqual([]);
      expect(idx.search('after').map(b => b.id)).toEqual(['hl-1']);
    });

    it('removeBlock 后不可搜且 getBlock 返回 undefined', () => {
      const idx = new SearchIndex();
      idx.buildIndex([mkBlock('hl-1', { content: 'gone' })]);
      idx.removeBlock('hl-1');
      expect(idx.search('gone')).toEqual([]);
      expect(idx.getBlock('hl-1')).toBeUndefined();
    });
  });

  describe('getIndexStats / clear', () => {
    it('统计项正确，clear 后归零', () => {
      const idx = new SearchIndex();
      idx.buildIndex([mkBlock('hl-1', { content: '苹果 香蕉' }), mkBlock('hl-2', { content: '苹果' })]);
      const s = idx.getIndexStats();
      expect(s.totalBlocks).toBe(2);
      expect(s.totalTerms).toBeGreaterThanOrEqual(2); // 苹果 + 香蕉（停用词外的词）
      idx.clear();
      expect(idx.getIndexStats().totalBlocks).toBe(0);
    });
  });

  describe('通配召回不被键序截断（回归：内容里的词返回空结果）', () => {
    it('目标词位于索引键序靠后时仍能被召回', () => {
      // 构造 >50 个不同双字词块，把"深海"放到第 60 个块，
      // 旧实现 Object.keys().filter().slice(0,50) 会按建索引键序盲目截断前 50 个词，
      // 导致"深海"排在 50 名之后而漏召回 → 返回空。修复后应召回 hl-60。
      const blocks: HighlightBlock[] = [];
      const fillerWords = ['苹果','香蕉','橙子','葡萄','西瓜','柠檬','芒果','草莓','蓝莓','樱桃',
        '番茄','黄瓜','土豆','萝卜','青菜','白菜','茄子','辣椒','大蒜','生姜',
        '牛肉','羊肉','猪肉','鸡肉','鸭肉','鱼肉','虾肉','蟹肉','贝类','海带',
        '米饭','面条','馒头','包子','饺子','油条','豆浆','牛奶','酸奶','奶酪',
        '红茶','绿茶','咖啡','可乐','果汁','啤酒','白酒','清酒','红酒','香槟',
        '书本','笔筒','纸张','橡皮','尺子']
      for (let i = 0; i < fillerWords.length; i++) {
        blocks.push(mkBlock(`hl-${i}`, { content: fillerWords[i] }))
      }
      // 第 60 个块含目标词"深海"
      blocks.push(mkBlock('hl-60', { content: '深海里有发光生物' }))
      const idx = new SearchIndex()
      idx.buildIndex(blocks)
      const r = idx.search('深海')
      expect(r.map(b => b.id)).toContain('hl-60')
    })

    it('单字查询可经通配捞到含该字的双字词块', () => {
      const idx = new SearchIndex()
      idx.buildIndex([
        mkBlock('hl-1', { content: '床头有本书' }),
        mkBlock('hl-2', { content: '今天天气好' })
      ])
      // 单字"床"：倒排无单字 key（建索引 length<2 跳过），只能靠通配 key.includes('床')
      const r = idx.search('床')
      expect(r.map(b => b.id)).toContain('hl-1')
    })
  })
});
