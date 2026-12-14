import fs from 'node:fs/promises';
import path from 'node:path';
import { ClientError } from './errors.js';

const ALLOWED_EXTENSIONS = new Set([
  '.png', '.jpg', '.gif', '.jpeg', '.webp', '.svg', '.ico',
  '.avif', '.heic', '.mp4', '.webm', '.ogg',
]);

export interface PreparedUpload {
  form: FormData;
  fileName: string;
  size: number;
}

/** 校验本地文件并构造 multipart/form-data；文件内容不会进入模型上下文。 */
export async function prepareUpload(filePath: string, type: string | undefined, maxUploadBytes: number): Promise<PreparedUpload> {
  const normalized = filePath.trim();
  if (/^(https?:|file:)/i.test(normalized)) {
    throw new ClientError('filePath 必须是本地文件路径，不接受 URL');
  }

  const absolute = path.resolve(normalized);
  const ext = path.extname(absolute).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new ClientError('不支持的文件扩展名，允许的扩展名：' + [...ALLOWED_EXTENSIONS].join(' '), 'UNSUPPORTED_FILE_FORMAT', 422);
  }

  let stats;
  try {
    stats = await fs.stat(absolute);
  } catch {
    throw new ClientError(`文件不存在或无法访问：${normalized}`);
  }
  if (!stats.isFile()) throw new ClientError(`不是普通文件：${normalized}`);
  if (stats.size > maxUploadBytes) {
    throw new ClientError(`文件大小 ${stats.size} 字节，超过上限 ${maxUploadBytes} 字节`);
  }
  try {
    await fs.access(absolute, fs.constants.R_OK);
  } catch {
    throw new ClientError(`文件不可读：${normalized}`);
  }

  const buffer = await fs.readFile(absolute);
  const form = new FormData();
  form.append('file', new Blob([buffer]), path.basename(absolute));
  if (type !== undefined) form.append('type', type);

  return { form, fileName: path.basename(absolute), size: stats.size };
}
