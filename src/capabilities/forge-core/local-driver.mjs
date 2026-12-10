import { normalizeRow, withImmediateTx } from '../../kernel/store.mjs';
import { embedWorkpadMarker } from './transport.mjs';

const refId = (ref) => (typeof ref === 'object' && ref !== null ? String(ref.id ?? ref.number ?? '') : String(ref ?? ''));

const LOCAL_FORGE_DDL = `
CREATE TABLE IF NOT EXISTS pf_local_items (
  item_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pf_local_comments (
  comment_id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL,
  marker TEXT NOT NULL,
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(item_id, marker)
);
CREATE TABLE IF NOT EXISTS pf_local_prs (
  pr_number INTEGER PRIMARY KEY AUTOINCREMENT,
  head_branch TEXT NOT NULL,
  base_branch TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  draft INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'open',
  merged INTEGER NOT NULL DEFAULT 0,
  head_sha TEXT,
  merge_strategy TEXT,
  linked_item_ids_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

export function createSqliteTaskStore(store) {
  if (!store || !store.db) {
    const err = new Error('createSqliteTaskStore requires a valid StoreHandle');
    err.code = 'PF_E_LOCAL_STORE_REQUIRED';
    throw err;
  }
  withImmediateTx(store, () => {
    store.db.exec(LOCAL_FORGE_DDL);
  });

  return {
    createItem({ id, title, body = '', state = 'open' }) {
      const itemId = String(id ?? '');
      if (!itemId) throw new Error('Local item id is required');
      const now = new Date().toISOString();
      return withImmediateTx(store, () => {
        store.db
          .prepare('INSERT OR REPLACE INTO pf_local_items(item_id, title, body, state, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
          .run(itemId, String(title ?? itemId), String(body ?? ''), String(state || 'open'), now, now);
        return { id: itemId, title: String(title ?? itemId), body: String(body ?? ''), state: String(state || 'open') };
      });
    },
    getItem(ref) {
      const row = normalizeRow(store.db.prepare('SELECT item_id, title, body, state, created_at, updated_at FROM pf_local_items WHERE item_id = ?').get(refId(ref)));
      if (!row) return null;
      return { id: row.item_id, title: row.title, body: row.body, state: row.state, createdAt: row.created_at, updatedAt: row.updated_at };
    },
    upsertComment(itemRef, marker, body) {
      const itemId = refId(itemRef);
      const now = new Date().toISOString();
      return withImmediateTx(store, () => {
        const existing = normalizeRow(
          store.db.prepare('SELECT comment_id FROM pf_local_comments WHERE item_id = ? AND marker = ?').get(itemId, String(marker))
        );
        if (existing) {
          store.db.prepare('UPDATE pf_local_comments SET body = ?, updated_at = ? WHERE comment_id = ?').run(String(body), now, existing.comment_id);
          return { commentId: existing.comment_id, updated: true };
        }
        const commentId = `lc_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
        store.db.prepare('INSERT INTO pf_local_comments(comment_id, item_id, marker, body, updated_at) VALUES (?, ?, ?, ?, ?)').run(commentId, itemId, String(marker), String(body), now);
        return { commentId, updated: false };
      });
    },
    listComments(itemRef) {
      return store.db
        .prepare('SELECT comment_id, item_id, marker, body, updated_at FROM pf_local_comments WHERE item_id = ? ORDER BY updated_at ASC')
        .all(refId(itemRef))
        .map((r) => {
          const row = normalizeRow(r);
          return { commentId: row.comment_id, itemId: row.item_id, marker: row.marker, body: row.body, updatedAt: row.updated_at };
        });
    },
    createLocalPR({ head, base, title, body = '', draft = false, headSha = null, linkedItemIds = [] }) {
      const now = new Date().toISOString();
      return withImmediateTx(store, () => {
        const info = store.db
          .prepare('INSERT INTO pf_local_prs(head_branch, base_branch, title, body, draft, state, merged, head_sha, linked_item_ids_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, \'open\', 0, ?, ?, ?, ?)')
          .run(String(head), String(base), String(title), String(body ?? ''), draft ? 1 : 0, headSha ?? null, JSON.stringify((linkedItemIds ?? []).map(String)), now, now);
        const number = Number(info.lastInsertRowid);
        return { number, url: `local://pr/${number}`, headSha: headSha ?? null };
      });
    },
    getLocalPR(prRef) {
      const row = normalizeRow(store.db.prepare('SELECT * FROM pf_local_prs WHERE pr_number = ?').get(Number(refId(prRef))));
      if (!row) return null;
      return {
        number: Number(row.pr_number),
        headBranch: row.head_branch,
        baseBranch: row.base_branch,
        title: row.title,
        body: row.body,
        draft: Number(row.draft) === 1,
        state: row.state,
        merged: Number(row.merged) === 1,
        mergeable: Number(row.merged) === 0,
        headSha: row.head_sha,
        mergeStrategy: row.merge_strategy ?? null,
        linkedItemIds: JSON.parse(row.linked_item_ids_json || '[]'),
        url: `local://pr/${row.pr_number}`,
      };
    },
    markMergedAndCloseItem(prRef, { strategy = 'squash', expectedHeadSha = null } = {}) {
      const num = Number(refId(prRef));
      const now = new Date().toISOString();
      return withImmediateTx(store, () => {
        const row = normalizeRow(store.db.prepare('SELECT * FROM pf_local_prs WHERE pr_number = ?').get(num));
        if (!row) {
          const err = new Error(`Local PR not found: ${num}`);
          err.code = 'PF_E_LOCAL_PR_NOT_FOUND';
          throw err;
        }
        if (Number(row.merged) === 1 || String(row.state).toLowerCase() === 'merged') {
          const err = new Error(`Local PR #${num} is already merged`);
          err.code = 'PF_E_FORGE_ALREADY_MERGED';
          throw err;
        }
        if (expectedHeadSha && (!row.head_sha || row.head_sha !== expectedHeadSha)) {
          const err = new Error(`Local PR headSha mismatch: expected ${expectedHeadSha}, got ${row.head_sha ?? 'null'}`);
          err.code = 'PF_E_FORGE_SHA_MISMATCH';
          throw err;
        }
        store.db
          .prepare('UPDATE pf_local_prs SET merged = 1, state = \'merged\', merge_strategy = ?, updated_at = ? WHERE pr_number = ?')
          .run(String(strategy), now, num);
        const linked = JSON.parse(row.linked_item_ids_json || '[]');
        const closedItemIds = [];
        for (const id of linked) {
          const info = store.db.prepare('UPDATE pf_local_items SET state = \'closed\', updated_at = ? WHERE item_id = ?').run(now, String(id));
          if (Number(info.changes) > 0) closedItemIds.push(String(id));
        }
        return { merged: true, sha: expectedHeadSha ?? row.head_sha ?? null, strategy, closedItemIds };
      });
    },
  };
}

export function createMemoryTaskStore(seed = {}) {
  const items = new Map();
  const comments = new Map();
  const prs = new Map();
  let nextPr = 1;
  for (const it of seed.items ?? []) items.set(String(it.id), { ...it, state: it.state ?? 'open' });

  return {
    getItem(ref) {
      const it = items.get(refId(ref));
      return it ? { ...it } : null;
    },
    upsertComment(itemRef, marker, body) {
      const id = refId(itemRef);
      const key = `${id}::${marker}`;
      const existed = comments.has(key);
      const commentId = existed ? comments.get(key).commentId : `c_${comments.size + 1}`;
      comments.set(key, { commentId, itemId: id, marker, body });
      return { commentId, updated: existed };
    },
    createLocalPR({ head, base, title, body, draft = false, headSha = null, linkedItemIds = [] }) {
      const number = nextPr;
      nextPr += 1;
      const pr = {
        number, headBranch: head, baseBranch: base, title, body: body ?? '', draft: Boolean(draft),
        state: 'open', merged: false, mergeable: true, headSha, linkedItemIds: linkedItemIds.map(String), url: `local://pr/${number}`,
      };
      prs.set(number, pr);
      return { number, url: pr.url, headSha };
    },
    getLocalPR(prRef) {
      const pr = prs.get(Number(refId(prRef)));
      return pr ? { ...pr } : null;
    },
    markMergedAndCloseItem(prRef, { strategy = 'squash', expectedHeadSha = null } = {}) {
      const num = Number(refId(prRef));
      const pr = prs.get(num);
      if (!pr) {
        const err = new Error(`Local PR not found: ${num}`);
        err.code = 'PF_E_LOCAL_PR_NOT_FOUND';
        throw err;
      }
      if (pr.merged || String(pr.state).toLowerCase() === 'merged') {
        const err = new Error(`Local PR #${num} is already merged`);
        err.code = 'PF_E_FORGE_ALREADY_MERGED';
        throw err;
      }
      if (expectedHeadSha && (!pr.headSha || pr.headSha !== expectedHeadSha)) {
        const err = new Error(`Local PR headSha mismatch: expected ${expectedHeadSha}, got ${pr.headSha ?? 'null'}`);
        err.code = 'PF_E_FORGE_SHA_MISMATCH';
        throw err;
      }
      pr.merged = true;
      pr.state = 'merged';
      pr.mergeStrategy = strategy;
      const closedItemIds = [];
      for (const id of pr.linkedItemIds ?? []) {
        const it = items.get(id);
        if (it) {
          it.state = 'closed';
          closedItemIds.push(id);
        }
      }
      return { merged: true, sha: expectedHeadSha ?? pr.headSha ?? null, strategy, closedItemIds };
    },
    _comments: comments,
  };
}

export function createLocalForgeDriver({ localTaskStore = null, mode = 'git-only', login = 'local-user' } = {}) {
  const need = (name) => {
    if (localTaskStore) return localTaskStore;
    const err = new Error(`localTaskStore is required for local-driver.${name}()`);
    err.code = 'PF_E_LOCAL_STORE_REQUIRED';
    throw err;
  };

  return Object.freeze({
    dialect: 'local',
    transport: mode,
    capabilities: Object.freeze({
      supportsPR: Boolean(localTaskStore?.createLocalPR),
      supportsWorkpad: Boolean(localTaskStore?.upsertComment),
      supportsRemoteChecks: false,
      supportsMerge: Boolean(localTaskStore?.markMergedAndCloseItem),
    }),
    async identity(ctx = {}) {
      return { provider: 'local', mode, host: 'local', login: ctx.login ?? login, authenticated: true };
    },
    async getItem(ref) {
      const item = await need('getItem').getItem(ref);
      if (!item) {
        const err = new Error(`Local item not found: ${String(ref)}`);
        err.code = 'PF_E_LOCAL_ITEM_NOT_FOUND';
        throw err;
      }
      return item;
    },
    async postWorkpad(itemRef, marker, markdown) {
      return need('postWorkpad').upsertComment(itemRef, marker, embedWorkpadMarker(marker, markdown));
    },
    async openPR(params) {
      return need('openPR').createLocalPR(params);
    },
    async getPRStatus(prRef) {
      const pr = await need('getPRStatus').getLocalPR(prRef);
      if (!pr) {
        const err = new Error(`Local PR not found: ${String(prRef)}`);
        err.code = 'PF_E_LOCAL_PR_NOT_FOUND';
        throw err;
      }
      return pr;
    },
    async mergePR(prRef, opts = {}) {
      return need('mergePR').markMergedAndCloseItem(prRef, opts);
    },
  });
}
