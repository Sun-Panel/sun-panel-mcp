import fs from 'node:fs/promises';
import path from 'node:path';
import type { Config } from './config.js';
import { ClientError } from './errors.js';

export interface BackupArtifact {
  artifactPath: string;
  fileName: string;
  expiresAt: string;
}

/** 清理文件名中的路径分隔符，避免 Content-Disposition 造成路径穿越。 */
function safeFileName(raw: string | undefined): string {
  const fallback = 'Sun-Panel_backup.zip';
  if (!raw) return fallback;
  const base = path.basename(raw.replace(/\\/g, '/')).trim();
  if (!base || base === '.' || base === '..') return fallback;
  return base.replace(/[\r\n]/g, '');
}

export async function saveBackup(body: ArrayBuffer, serverFileName: string | undefined, config: Config): Promise<BackupArtifact> {
  await fs.mkdir(config.backupDir, { recursive: true });
  const fileName = safeFileName(serverFileName);
  const artifactPath = path.join(config.backupDir, fileName);
  await fs.writeFile(artifactPath, Buffer.from(body));

  const expiresAt = new Date(Date.now() + config.backupTtlMinutes * 60_000).toISOString();
  // 到点自动清理；unref 避免定时器阻止进程退出。
  const timer = setTimeout(() => {
    void fs.unlink(artifactPath).catch(() => undefined);
  }, config.backupTtlMinutes * 60_000);
  timer.unref?.();

  return { artifactPath, fileName, expiresAt };
}

/** 启动时按 TTL 清理遗留的临时备份文件。 */
export async function cleanupExpiredBackups(config: Config, now = Date.now()): Promise<string[]> {
  let entries;
  try {
    entries = await fs.readdir(config.backupDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const removed: string[] = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const fullPath = path.join(config.backupDir, entry.name);
    try {
      const stats = await fs.stat(fullPath);
      if (now - stats.mtimeMs >= config.backupTtlMinutes * 60_000) {
        await fs.unlink(fullPath);
        removed.push(fullPath);
      }
    } catch {
      // 清理失败不影响服务启动
    }
  }
  return removed;
}
