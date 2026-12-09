import { execFileSync } from 'node:child_process';
import type { CollectionEntry } from 'astro:content';

let gitDates: Map<string, Date> | undefined;

/**
 * 一次性读取 git 历史，得到每个文件最后一次提交的时间。
 * 没有 git（例如部分 CI 环境）时返回空 Map，页面就不显示更新时间。
 */
function getGitLastModified(): Map<string, Date> {
  if (gitDates) return gitDates;
  gitDates = new Map();
  try {
    const output = execFileSync('git', ['log', '--format=%cI', '--name-only'], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    let current: string | undefined;
    for (const raw of output.split('\n')) {
      const line = raw.trim();
      if (/^\d{4}-\d{2}-\d{2}T/.test(line)) {
        // 提交时间行；其后的文件行都使用这个时间，直到下一个时间行
        current = line;
      } else if (line && current && !gitDates.has(line)) {
        // git log 从新到旧输出，只记录第一次出现的（即最新一次提交）
        gitDates.set(line, new Date(current));
      }
    }
  } catch {
    // 无法执行 git 时忽略
  }
  return gitDates;
}

/**
 * 返回内容条目对应文件最后一次提交的时间。
 * 文件未被 git 跟踪（例如刚新建的页面）时返回 undefined。
 */
export function lastModifiedOf(entry: Pick<CollectionEntry<'docs'>, 'filePath'>): Date | undefined {
  if (!entry.filePath) return undefined;
  return getGitLastModified().get(entry.filePath);
}
