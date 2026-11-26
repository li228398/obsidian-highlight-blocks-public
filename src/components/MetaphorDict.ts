export interface MetaphorItem {
  key: string
  displayName: string
  realMeaning: string
  explanation: string
}

export interface MetaphorCategory {
  title: string
  description: string
  items: MetaphorItem[]
}

export const townMetaphors: MetaphorCategory = {
  title: '🏠 知识小镇',
  description: '把你的高亮块想象成一个生机勃勃的小镇，每个块都是小镇的居民，它们有自己的心情、年龄和完整度。',
  items: [
    {
      key: 'resident',
      displayName: '居民',
      realMeaning: '高亮块',
      explanation: '每个高亮块都是小镇的一位居民，拥有独特的身份和状态。'
    },
    {
      key: 'community',
      displayName: '社区',
      realMeaning: '主题',
      explanation: '社区是居民们聚集的地方，同一个主题下的高亮块会住在同一个社区。'
    },
    {
      key: 'mood',
      displayName: '心情',
      realMeaning: '心情值',
      explanation: '心情反映了高亮块的综合状态值（受年龄、完整度、更新频率、评分、被引用等多种因素影响）。注意：这是小镇居民的「心情值」，与记忆森林里叶子的「生机/复习强度」是两个独立维度。'
    },
    {
      key: 'completeness',
      displayName: '完整度',
      realMeaning: '元数据完整度',
      explanation: '完整度衡量高亮块的元数据是否完善，包括标题、标签、主题等信息的填写情况。'
    },
    {
      key: 'newborn',
      displayName: '新生儿',
      realMeaning: '新创建的高亮块',
      explanation: '刚刚创建的高亮块就像新生儿一样，需要你的关注和照顾。'
    },
    {
      key: 'aging',
      displayName: '老龄化',
      realMeaning: '长期未更新',
      explanation: '长时间没有更新的高亮块会变老，心情可能会下降。'
    },
    {
      key: 'fat',
      displayName: '字数偏多',
      realMeaning: '内容过长',
      explanation: '内容过于冗长的高亮块就像超重一样，建议适当精简。'
    },
    {
      key: 'homeless',
      displayName: '无家可归',
      realMeaning: '没有主题',
      explanation: '没有分配主题的高亮块就像无家可归的居民，建议为它们找到合适的社区。'
    },
    {
      key: 'mayor',
      displayName: '镇长',
      realMeaning: '你',
      explanation: '作为镇长，你负责管理整个小镇，关心居民们的健康和幸福。'
    },
    {
      key: 'weather',
      displayName: '天气',
      realMeaning: '整体心情值',
      explanation: '小镇的天气 = 所有居民的整体心情值：☀️晴朗=心情好，🌧️雨天=心情低落，❄️寒冬=亟需关怀。🌡️温度来自平均字数（写得越多越暖），💨风力来自平均完整度（越不完整风越大）。它是隐喻，不是真实天气；与记忆森林的树木生机无关。'
    },
    {
      key: 'move',
      displayName: '搬家',
      realMeaning: '更换主题',
      explanation: '当你为高亮块更换主题时，它就像搬到了一个新的社区。'
    },
    {
      key: 'rating',
      displayName: '评分',
      realMeaning: '用户评分',
      explanation: '你可以为居民打分，3星表示优质居民，它们会获得特殊荣誉。'
    },
    {
      key: 'online',
      displayName: '在线状态',
      realMeaning: '最近活动时间',
      explanation: '🟢活跃=1天内更新，🟡在线=7天内更新，🔵离线=30天内更新，🔴沉睡=超过30天未更新。'
    }
  ]
}

export const forestMetaphors: MetaphorCategory = {
  title: '🌲 记忆森林',
  description: '把你的知识记忆想象成一片森林，每个高亮块都是一片叶子，通过复习让它们茁壮成长。',
  items: [
    {
      key: 'forest',
      displayName: '森林',
      realMeaning: '知识库',
      explanation: '你的所有高亮块构成了一片生机勃勃的森林，需要定期浇水和照料。'
    },
    {
      key: 'tree',
      displayName: '树',
      realMeaning: '主题',
      explanation: '每棵树代表一个主题，树上的叶子都是该主题下的高亮块。'
    },
    {
      key: 'leaf',
      displayName: '叶子',
      realMeaning: '复习中的高亮块',
      explanation: '每个高亮块都是一片叶子，通过复习（浇水）让它保持健康状态。'
    },
    {
      key: 'water',
      displayName: '浇水',
      realMeaning: '复习',
      explanation: '点击浇水按钮进行复习，帮助叶子保持健康，防止枯萎。'
    },
    {
      key: 'litter',
      displayName: '落叶',
      realMeaning: '逾期未复习的块',
      explanation: '超过复习时间未复习的块会变成落叶，需要及时浇水恢复。'
    },
    {
      key: 'glacier',
      displayName: '冻土',
      realMeaning: '长期逾期的块',
      explanation: '落叶堆积太久会被冻住，分为可解冻（30-60天）和永久冰化（≥60天）。'
    },
    {
      key: 'fruit',
      displayName: '果实',
      realMeaning: '成熟的高亮块',
      explanation: '经过多次成功复习后，叶子会结出果实，表示你已经牢固掌握了这块知识。'
    },
    {
      key: 'harvest',
      displayName: '采摘',
      realMeaning: '确认掌握',
      explanation: '采摘果实表示你确认已经完全掌握了这块知识，可以获得奖励。'
    },
    {
      key: 'ranger',
      displayName: '护林员',
      realMeaning: '复习管理器',
      explanation: '护林员日志记录了需要浇水和采摘的任务，帮助你管理复习进度。'
    },
    {
      key: 'bud',
      displayName: '嫩芽',
      realMeaning: '未复习过的卡片',
      explanation: '还没复习过的高亮块是嫩芽状态，复习一次后会成长为绿叶。'
    },
    {
      key: 'flower',
      displayName: '花朵',
      realMeaning: '学习中的块',
      explanation: '经过几次复习后，嫩芽会开花，表示正在稳步掌握中。'
    },
    {
      key: 'loose',
      displayName: '松动',
      realMeaning: '即将逾期的块',
      explanation: '快要逾期的块会先松动，提醒你需要尽快复习；再不复习就会掉落进落叶堆。'
    }
  ]
}

export const networkMetaphors: MetaphorCategory = {
  title: '🕸️ 知识网络',
  description: '展示高亮块之间的关联关系，帮助你发现知识之间的联系。',
  items: [
    {
      key: 'node',
      displayName: '节点',
      realMeaning: '标签、主题、文件',
      explanation: '每个节点代表一个标签、主题或文件，节点大小表示关联的高亮块数量。'
    },
    {
      key: 'link',
      displayName: '连接',
      realMeaning: '关联关系',
      explanation: '节点之间的连线表示它们之间存在关联，线的粗细表示关联强度。'
    },
    {
      key: 'cluster',
      displayName: '聚类',
      realMeaning: '主题分组',
      explanation: '相似的节点会自动聚在一起，形成不同颜色的聚类。'
    }
  ]
}
