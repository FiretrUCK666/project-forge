#!/usr/bin/env node
/**
 * zip.mjs —— 薄重导出代理（底层实现已下沉至套件自包含原语 `kit/skills/lib/snapshot-zip.mjs`）。
 *
 * 保留本入口全部具名导出，确保 `.github/workflows/release.yml`、`scripts/lib/equip-upgrade.mjs`
 * 与 `scripts/lib/update-net.mjs` 100% 零破坏兼容。
 */

export {
  MAX_UNCOMPRESSED_ENTRY,
  MAX_UNCOMPRESSED_TOTAL,
  ZIP32_MAX_BYTES,
  ZIP32_MAX_ENTRIES,
  crc32,
  readZip,
  stripCommonPrefix,
  writeZip,
} from '../kit/skills/lib/snapshot-zip.mjs'
