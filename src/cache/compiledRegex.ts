/**
 * 预编译正则表达式优化
 * 将扫描过程中使用的正则表达式预编译，提升性能
 */

// 高亮块解析正则表达式
export const REGEX_PATTERNS = {
  // 主题匹配：> [!highlight-{主题}]
  HIGHLIGHT_THEME: /\[!highlight(?:-([^\]]+))?\]/,
  
  // 块ID匹配：^hl-{timestamp}-{random}（严格锚定行首行尾，防止误匹配块链接）
  BLOCK_ID: /^\^hl-[a-z0-9\-]+$/,
  
  // 标题匹配：[title:: 标题]
  TITLE: /\[title::\s*([^\]]+)\]/,
  
  // 标签匹配：#标签名
  TAG: /#[^\s#]+/g,
  
  // 内联字段匹配：[field:: value]
  INLINE_FIELD: /\[([a-zA-Z]+)::\s*([^\]]+)\]/,
  
  // 注释开始：%%
  COMMENT_START: /^%%/,
  
  // 注释结束：%%
  COMMENT_END: /%%$/,
  
  // 主题行匹配
  THEME_LINE: /^> $!highlight-([^$\]]+)\]/m,
  
  // ID行匹配（带标题）—— 严格锚定行首行尾
  ID_LINE_WITH_TITLE: /^\^(hl-[a-z0-9\-]+)\s+\[title::\s*([^\]]+)\]$/,
  
  // 纯ID行匹配 —— 严格锚定行首行尾
  ID_LINE_ONLY: /^\^(hl-[a-z0-9\-]+)$/,
  
  // 多行注释开始
  MULTILINE_COMMENT_START: /^%%(.+)$/,
  
  // 多行注释结束
  MULTILINE_COMMENT_END: /^(.+%%)$/,
};

// 预编译的缓存
const compiledRegexCache: Map<string, RegExp> = new Map();

/**
 * 获取预编译的正则表达式
 */
export function getCompiledRegex(pattern: RegExp): RegExp {
  const key = pattern.source;
  let compiled = compiledRegexCache.get(key);
  if (!compiled) {
    compiled = new RegExp(pattern.source, pattern.flags);
    compiledRegexCache.set(key, compiled);
  }
  return compiled;
}

/**
 * 块解析器类 - 使用预编译正则表达式
 */
export class BlockParser {
  private themeRegex: RegExp;
  private idRegex: RegExp;
  private titleRegex: RegExp;
  private tagRegex: RegExp;
  private inlineFieldRegex: RegExp;

  constructor() {
    this.themeRegex = getCompiledRegex(REGEX_PATTERNS.HIGHLIGHT_THEME);
    this.idRegex = getCompiledRegex(REGEX_PATTERNS.BLOCK_ID);
    this.titleRegex = getCompiledRegex(REGEX_PATTERNS.TITLE);
    this.tagRegex = new RegExp(REGEX_PATTERNS.TAG.source, REGEX_PATTERNS.TAG.flags);
    this.inlineFieldRegex = getCompiledRegex(REGEX_PATTERNS.INLINE_FIELD);
  }

  /**
   * 重置所有正则表达式的 lastIndex
   */
  reset(): void {
    this.themeRegex.lastIndex = 0;
    this.idRegex.lastIndex = 0;
    this.titleRegex.lastIndex = 0;
    this.tagRegex.lastIndex = 0;
    this.inlineFieldRegex.lastIndex = 0;
  }

  /**
   * 解析主题
   */
  parseTheme(line: string): string | null {
    this.themeRegex.lastIndex = 0;
    const match = this.themeRegex.exec(line);
    return match ? (match[1] || null) : null;
  }

  /**
   * 解析块ID
   */
  parseBlockId(line: string): string | null {
    this.idRegex.lastIndex = 0;
    const match = this.idRegex.exec(line);
    return match ? match[1] : null;
  }

  /**
   * 解析标题
   */
  parseTitle(line: string): string | null {
    this.titleRegex.lastIndex = 0;
    const match = this.titleRegex.exec(line);
    return match ? match[1].trim() : null;
  }

  /**
   * 解析ID行（同时提取ID和标题）
   */
  parseIdLine(line: string): { id: string | null; title: string | null } {
    const result = { id: null as string | null, title: null as string | null };
    
    // 尝试匹配带标题的格式
    this.idRegex.lastIndex = 0;
    const idMatch = this.idRegex.exec(line);
    if (idMatch) {
      result.id = idMatch[1];
    }
    
    // 尝试匹配标题
    this.titleRegex.lastIndex = 0;
    const titleMatch = this.titleRegex.exec(line);
    if (titleMatch) {
      result.title = titleMatch[1].trim();
    }
    
    return result;
  }

  /**
   * 解析所有标签
   */
  parseTags(content: string): string[] {
    this.tagRegex.lastIndex = 0;
    const tags: string[] = [];
    let match;
    while ((match = this.tagRegex.exec(content)) !== null) {
      tags.push(match[0].slice(1));
    }
    return tags;
  }

  /**
   * 从内容中移除标签
   */
  removeTags(content: string): string {
    this.tagRegex.lastIndex = 0;
    return content.replace(this.tagRegex, '').trim();
  }

  /**
   * 解析内联字段
   */
  parseInlineFields(line: string): Array<{ field: string; value: string }> {
    const fields: Array<{ field: string; value: string }> = [];
    this.inlineFieldRegex.lastIndex = 0;
    let match;
    while ((match = this.inlineFieldRegex.exec(line)) !== null) {
      fields.push({
        field: match[1],
        value: match[2].trim()
      });
    }
    return fields;
  }

  /**
   * 检测是否是注释行
   */
  isCommentLine(line: string): boolean {
    const trimmed = line.trim();
    return trimmed.startsWith('%%') || trimmed.endsWith('%%');
  }

  /**
   * 提取注释内容
   */
  extractCommentContent(line: string): string | null {
    const trimmed = line.trim();
    if (trimmed.startsWith('%%') && trimmed.endsWith('%%')) {
      return trimmed.slice(2, -2).trim();
    }
    return null;
  }
}

/**
 * 创建解析器实例（单例模式）
 */
let parserInstance: BlockParser | null = null;

export function getBlockParser(): BlockParser {
  if (!parserInstance) {
    parserInstance = new BlockParser();
  }
  parserInstance.reset();
  return parserInstance;
}

/**
 * 快速解析ID和标题
 */
export function fastParseIdAndTitle(line: string): { id: string; title: string } {
  const parser = getBlockParser();
  const result = parser.parseIdLine(line);
  return {
    id: result.id || '',
    title: result.title || ''
  };
}

/**
 * 行类型检测器
 */
export enum LineType {
  EMPTY = 'empty',
  THEME = 'theme',
  CONTENT = 'content',
  TAG = 'tag',
  ID_LINE = 'id_line',
  COMMENT = 'comment',
  METADATA = 'metadata',
  OTHER = 'other'
}

export function detectLineType(line: string, isFirstLine: boolean): LineType {
  const trimmed = line.trim();
  
  if (!trimmed) {
    return LineType.EMPTY;
  }
  
  if (trimmed.startsWith('>')) {
    const content = trimmed.slice(1).trim();
    
    if (content.startsWith('[!highlight')) {
      return LineType.THEME;
    }
    
    // 以 # 开头但没有后跟空格的才是标签（如 #tag），后跟空格的是 Markdown 标题（如 # 标题）
    if (content.startsWith('#') && !/^#+\s/.test(content)) {
      return LineType.TAG;
    }
    
    if (content.startsWith('[') && content.includes('::')) {
      return LineType.METADATA;
    }
    
    return LineType.CONTENT;
  }
  
  if (trimmed.startsWith('^')) {
    return LineType.ID_LINE;
  }
  
  if (trimmed.startsWith('%%')) {
    return LineType.COMMENT;
  }
  
  return LineType.OTHER;
}


