#!/bin/sh
# project-forge: githooks-pre-commit
# Cross-host Git pre-commit guard: blocks non-doc commits directly on protected branches
# and modifications/deletions of existing do-not-edit / archive files on any branch.
# Allows unborn HEAD, merge/rebase/cherry-pick/revert states, Case 1 pure docs,
# newly added release notes, PF_ALLOW_DIRECT_COMMIT=1, and chains pre-commit.local.

set -eu

case "${PF_ALLOW_DIRECT_COMMIT:-}" in
  1|true|yes)
    exit 0
    ;;
esac

# Allow unborn HEAD (initial commit before any commit exists)
if ! git rev-parse --verify --quiet HEAD >/dev/null 2>&1; then
  exit 0
fi

# Allow merge / rebase / cherry-pick / revert in progress
git_dir=$(git rev-parse --git-dir 2>/dev/null || printf '.git')
if [ -f "${git_dir}/MERGE_HEAD" ] \
  || [ -f "${git_dir}/REBASE_HEAD" ] \
  || [ -d "${git_dir}/rebase-merge" ] \
  || [ -d "${git_dir}/rebase-apply" ] \
  || [ -f "${git_dir}/CHERRY_PICK_HEAD" ] \
  || [ -f "${git_dir}/REVERT_HEAD" ]; then
  exit 0
fi

# Helper kept at top-level (not nested inside $(...)) for macOS /bin/sh (bash 3.2.57) compatibility
pf_find_non_doc() {
  git diff --cached --name-only 2>/dev/null | while IFS= read -r p; do
    [ -z "$p" ] && continue
    case "$p" in
      docs/release-notes/*) continue ;;
      AGENTS.md|SKILL.md|CLAUDE.md|.github/*|.project-forge/*|.agents/*|docs/archive/*) printf '%s\n' "$p"; break ;;
      *.md|*.txt|*.rst) continue ;;
      *) printf '%s\n' "$p"; break ;;
    esac
  done
}

# Primary path: delegate to vendored zero-host guard primitive
if command -v node >/dev/null 2>&1 && [ -f ".agents/skills/pf-run.mjs" ]; then
  if ! node ".agents/skills/pf-run.mjs" guard --stage pre-commit; then
    exit 2
  fi
else
  # Minimal POSIX fallback when node or .agents/skills/pf-run.mjs is absent
  cur_branch=$(git symbolic-ref --quiet --short HEAD 2>/dev/null || true)
  default_branch="${PF_DEFAULT_BRANCH:-}"
  if [ -z "$default_branch" ]; then
    default_branch=$(git config --local --get init.defaultBranch 2>/dev/null || true)
  fi
  if [ -z "$default_branch" ]; then
    if git show-ref --verify --quiet refs/heads/main 2>/dev/null; then
      default_branch="main"
    elif git show-ref --verify --quiet refs/heads/master 2>/dev/null; then
      default_branch="master"
    else
      default_branch="main"
    fi
  fi
  protected_list="${PF_PROTECTED_BRANCHES:-$default_branch}"
  on_protected=0
  for pb in $(printf '%s' "$protected_list" | tr ',;' '  '); do
    if [ -n "$cur_branch" ] && [ "$cur_branch" = "$pb" ]; then
      on_protected=1
      break
    fi
  done
  if [ "$on_protected" = "1" ]; then
    non_doc=$(pf_find_non_doc || true)
    if [ -n "$non_doc" ]; then
      printf 'BLOCKED_GUARD_PROTECTED_BRANCH: 受保护分支 %s 禁止直接提交非放行文件（%s）。\n' "$cur_branch" "$non_doc" >&2
      printf 'Next: node ".agents/skills/dev-flow/scripts/flow.mjs" start --task <taskId> --adopt-dirty\n' >&2
      exit 2
    fi
  fi
fi

case "${PF_SKIP_LOCAL_HOOKS:-}" in
  1|true|yes)
    exit 0
    ;;
esac

hook_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
local_hook="${hook_dir}/pre-commit.local"
if [ -f "$local_hook" ]; then
  if [ -x "$local_hook" ]; then
    "$local_hook" "$@"
  else
    sh "$local_hook" "$@"
  fi
fi

exit 0
