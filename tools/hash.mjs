/**
 * 密码哈希工具：生成 SHA-256（hex），用于 data/config.json 中的
 * owner.passwordSha256 与 salespeople[].passwordSha256。
 *
 * 用法：
 *   node tools/hash.mjs <明文密码> [<明文密码2> ...]
 *
 * 安全约定：明文密码只出现在这条命令的输入里，config.json 与 git 历史中只有哈希。
 * 与 Functions 端校验逻辑（functions/_shared.js 的 sha256Hex）保持同一算法。
 */
import { createHash } from 'node:crypto';

const args = process.argv.slice(2);
if (!args.length) {
  console.error('用法: node tools/hash.mjs <明文密码> [...]');
  process.exit(1);
}
for (const pw of args) {
  console.log(createHash('sha256').update(pw, 'utf8').digest('hex'));
}
