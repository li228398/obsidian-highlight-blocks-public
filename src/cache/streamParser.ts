/**
 * 行级流式解析接口
 * 用于边读边解析，避免全量加载文件内容
 */

import { App, TFile } from 'obsidian';
import { HighlightBlock } from '../types';
import { generateBlockId } from '../utils/helpers';
import { 
  BlockParser, 
  getBlockParser, 
  LineType, 
  detectLineType,
  fastParseIdAndTitle
} from './compiledRegex';

export interface StreamParseOptions {
  maxBlockSize?: number;      // 单个块最大行数
  skipEmptyLines?: boolean;   // 跳过空行
  enableOptimisticParse?: boolean;  // 启用乐观解析
}

const DEFAULT_OPTIONS: StreamParseOptions = {
  maxBlockSize: 100,
  skipEmptyLines: true,
  enableOptimisticParse: true
};

/**
 * Callout 块流式解析器
 */
export class BlockStreamParser {
  private parser: BlockParser;
  private options: StreamParseOptions;
  
  // 当前解析状态
  private currentBlock: {
    lines: string[];
    lineNumbers: number[];
    theme: string | null;
    id: string | null;
    title: string | null;
    contentLines: string[];
    contentLineNumbers: number[];
    tags: string[];
    isInComment: boolean;
    commentBuffer: string;
  } | null = null;

  constructor(options: StreamParseOptions = DEFAULT_OPTIONS) {
    this.parser = getBlockParser();
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  /**
   * 重置解析器状态
   */
  reset(): void {
    this.parser.reset();
    this.currentBlock = null;
  }

  /**
   * 处理一行内容
   */
  processLine(line: string, lineNumber: number): HighlightBlock | null {
    const trimmedLine = line.trim();
    const lineType = detectLineType(line, this.currentBlock === null);

    // 检测到新的高亮块开始
    if (lineType === LineType.THEME) {
      // 先完成当前的块
      const completed = this.finalizeCurrentBlock(lineNumber);
      
      // 开始新的块
      this.startNewBlock(line, lineNumber);
      
      return completed;
    }

    // 如果还没有开始解析任何块，跳过
    if (!this.currentBlock) {
      return null;
    }

    // 检查是否超过最大块大小
    if (this.currentBlock.lines.length >= (this.options.maxBlockSize || 100)) {
      const completed = this.finalizeCurrentBlock(lineNumber);
      return completed;
    }

    // 处理注释
    if (this.handleComment(trimmedLine, lineNumber)) {
      return null;
    }

    // 处理 ID 行
    if (lineType === LineType.ID_LINE) {
      return this.handleIdLine(trimmedLine, lineNumber);
    }

    // 处理标签行
    if (lineType === LineType.TAG) {
      this.handleTagLine(trimmedLine);
      return null;
    }

    // 处理元数据行
    if (lineType === LineType.METADATA) {
      this.handleMetadataLine(trimmedLine);
      return null;
    }

    // 处理内容行
    if (lineType === LineType.CONTENT || (this.options.skipEmptyLines && trimmedLine)) {
      this.handleContentLine(line, lineNumber);
    }

    return null;
  }

  /**
   * 完成解析并返回剩余的块
   */
  finalize(): HighlightBlock | null {
    if (!this.currentBlock) {
      return null;
    }
    return this.finalizeCurrentBlock(-1);
  }

  /**
   * 开始新的块
   */
  private startNewBlock(line: string, lineNumber: number): void {
    const theme = this.parser.parseTheme(line);
    
    this.currentBlock = {
      lines: [line],
      lineNumbers: [lineNumber],
      theme,
      id: null,
      title: null,
      contentLines: [],
      contentLineNumbers: [],
      tags: [],
      isInComment: false,
      commentBuffer: ''
    };
  }

  /**
   * 完成当前块并返回
   */
  private finalizeCurrentBlock(endLineNumber: number): HighlightBlock | null {
    if (!this.currentBlock || !this.currentBlock.id) {
      this.currentBlock = null;
      return null;
    }

    const block = this.currentBlock;
    this.currentBlock = null;

    // 构建内容（不再用正则扫描 #标签，标签统一由调用方通过 metadataCache 注入）
    const content = block.contentLines.join('\n').trim();

    // 解析创建时间
    const blockId = block.id || '';
    const timestamp = parseInt(blockId.split('-')[1] || '0');
    const createdAt = isNaN(timestamp) ? Date.now() : timestamp * 1000;

    return {
      id: blockId || generateBlockId(),
      title: block.title || undefined,
      theme: block.theme || 'default',
      content,
      tags: block.tags || [],
      filePath: '',
      fileName: '',
      lineNumber: block.lineNumbers[0] || 0,
      createdAt,
      updatedAt: Date.now(),
      copiedCount: 0,
      lastCopiedAt: null,
      isFavorite: false,
      referenceCount: 0,
      lastAccessedAt: Date.now(),
      fileModifiedAt: Date.now(),
      lastModifiedAt: Date.now()
    };
  }

  /**
   * 处理注释行
   */
  private handleComment(trimmedLine: string, lineNumber: number): boolean {
    if (!this.currentBlock) return false;

    if (trimmedLine.startsWith('%%')) {
      if (trimmedLine.endsWith('%%')) {
        // 单行注释
        const content = trimmedLine.slice(2, -2).trim();
        this.handleInlineFields(content);
      } else {
        // 多行注释开始
        this.currentBlock.isInComment = true;
        this.currentBlock.commentBuffer = trimmedLine.slice(2).trim();
      }
      return true;
    }

    if (trimmedLine.endsWith('%%') && this.currentBlock.isInComment) {
      // 多行注释结束
      this.currentBlock.isInComment = false;
      this.currentBlock.commentBuffer += ' ' + trimmedLine.slice(0, -2).trim();
      this.handleInlineFields(this.currentBlock.commentBuffer);
      this.currentBlock.commentBuffer = '';
      return true;
    }

    if (this.currentBlock.isInComment) {
      this.currentBlock.commentBuffer += ' ' + trimmedLine;
      return true;
    }

    return false;
  }

  /**
   * 处理 ID 行
   */
  private handleIdLine(line: string, lineNumber: number): HighlightBlock | null {
    if (!this.currentBlock) return null;

    const { id, title } = fastParseIdAndTitle(line);
    
    if (id) {
      this.currentBlock.id = id;
      this.currentBlock.title = title;
    }

    // ID 行是块的结束标志
    return this.finalizeCurrentBlock(lineNumber);
  }

  /**
   * 处理标签行
   */
  private handleTagLine(line: string): void {
    if (!this.currentBlock) return;
    
    const content = line.slice(1).trim(); // 移除 >
    const tags = content.split(/\s+/).filter(t => t.startsWith('#'));
    this.currentBlock.tags.push(...tags.map(t => t.slice(1)));
  }

  /**
   * 处理元数据行
   */
  private handleMetadataLine(line: string): void {
    if (!this.currentBlock) return;
    this.handleInlineFields(line);
  }

  /**
   * 处理内联字段
   */
  private handleInlineFields(content: string): void {
    if (!this.currentBlock) return;
    
    const fields = this.parser.parseInlineFields(content);
    for (const { field, value } of fields) {
      if (field === 'title') {
        this.currentBlock.title = value;
      }
    }
  }

  /**
   * 处理内容行
   */
  private handleContentLine(line: string, lineNumber: number): void {
    if (!this.currentBlock) return;
    
    const content = line.replace(/^>\s?/, '').trim();
    if (content) {
      // 支持 Markdown # 标题语法：如果还没有标题且内容以 # 开头，提取为标题
      if (!this.currentBlock.title && /^#+\s/.test(content)) {
        this.currentBlock.title = content.replace(/^#+\s*/, '');
        return;
      }
      this.currentBlock.contentLines.push(content);
      this.currentBlock.contentLineNumbers.push(lineNumber);
    }
    this.currentBlock.lines.push(line);
    this.currentBlock.lineNumbers.push(lineNumber);
  }
}

/**
 * 异步流式文件扫描器
 */
export class StreamFileScanner {
  private app: App;
  private parser: BlockStreamParser;
  private options: StreamParseOptions;

  constructor(
    app: App,
    options: StreamParseOptions = DEFAULT_OPTIONS
  ) {
    this.app = app;
    this.options = options;
    this.parser = new BlockStreamParser(options);
  }

  /**
   * 流式扫描单个文件
   */
  async* scanFile(
    file: TFile,
    existingData?: Record<string, Partial<HighlightBlock>>
  ): AsyncGenerator<HighlightBlock> {
    if (!file || file.extension !== 'md') {
      return;
    }

    this.parser.reset();
    const content = await this.app.vault.read(file);
    const lines = content.split('\n');

    for (let i = 0; i < lines.length; i++) {
      const block = this.parser.processLine(lines[i], i);
      
      if (block) {
        // 补充文件信息
        block.filePath = file.path;
        block.fileName = file.name;
        block.fileModifiedAt = file.stat.mtime;
        
        // 合并动态数据
        if (existingData?.[block.id]) {
          const existing = existingData[block.id];
          block.copiedCount = existing.copiedCount || 0;
          block.lastCopiedAt = existing.lastCopiedAt || null;
          block.isFavorite = existing.isFavorite || false;
          block.isStar = existing.isStar || false;
          block.updatedAt = existing.updatedAt || block.createdAt;
          block.lastAccessedAt = existing.lastAccessedAt || null;
        }
        
        yield block;
      }
    }

    // 处理文件末尾可能剩余的块
    const finalBlock = this.parser.finalize();
    if (finalBlock) {
      finalBlock.filePath = file.path;
      finalBlock.fileName = file.name;
      finalBlock.fileModifiedAt = file.stat.mtime;
      
      if (existingData?.[finalBlock.id]) {
        const existing = existingData[finalBlock.id];
        finalBlock.copiedCount = existing.copiedCount || 0;
        finalBlock.lastCopiedAt = existing.lastCopiedAt || null;
        finalBlock.isFavorite = existing.isFavorite || false;
        finalBlock.isStar = existing.isStar || false;
        finalBlock.updatedAt = existing.updatedAt || finalBlock.createdAt;
        finalBlock.lastAccessedAt = existing.lastAccessedAt || null;
      }
      
      yield finalBlock;
    }
  }

  /**
   * 扫描所有文件
   */
  async* scanAllFiles(
    existingData?: Record<string, Partial<HighlightBlock>>
  ): AsyncGenerator<HighlightBlock> {
    const files = this.app.vault.getMarkdownFiles();
    
    for (const file of files) {
      yield* this.scanFile(file, existingData);
    }
  }
}

/**
 * 批量流式扫描（带进度回调）
 */
export async function streamScanWithProgress(
  app: App,
  existingData: Record<string, Partial<HighlightBlock>> | undefined,
  onProgress?: (processed: number, total: number, block: HighlightBlock) => void
): Promise<HighlightBlock[]> {
  const scanner = new StreamFileScanner(app);
  const files = app.vault.getMarkdownFiles();
  const blocks: HighlightBlock[] = [];
  
  for (let i = 0; i < files.length; i++) {
    for await (const block of scanner.scanFile(files[i], existingData)) {
      blocks.push(block);
      onProgress?.(i + 1, files.length, block);
    }
  }
  
  return blocks;
}

/**
 * 快速流式解析（单次使用）
 */
export async function quickStreamScan(
  app: App,
  file: TFile,
  existingData?: Record<string, Partial<HighlightBlock>>
): Promise<HighlightBlock[]> {
  const scanner = new StreamFileScanner(app);
  const blocks: HighlightBlock[] = [];
  
  for await (const block of scanner.scanFile(file, existingData)) {
    blocks.push(block);
  }
  
  return blocks;
}
