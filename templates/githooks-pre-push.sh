#!/bin/sh
# project-forge: githooks-pre-push
# Cross-host Git pre-push guard: blocks direct push to the default branch,
# allows branch deletions (all-zero local_sha) and PF_ALLOW_DIRECT_PUSH=1.

set -eu

case "${PF_ALLOW_DIRECT_PUSH:-}" in
  1|true|yes)
    exit 0
    ;;
esac

remote_name="${1:-origin}"

resolve_default_branch() {
  if [ -n "${PF_DEFAULT_BRANCH:-}" ]; then
    printf '%s\n' "$PF_DEFAULT_BRANCH"
    return 0
  fi

  sym=$(git symbolic-ref -q "refs/remotes/${remote_name}/HEAD" 2>/dev/null || true)
  if [ -n "$sym" ]; then
    prefix="refs/remotes/${remote_name}/"
    case "$sym" in
      "${prefix}"*)
        printf '%s\n' "${sym#"$prefix"}"
        return 0
        ;;
    esac
  fi

  local_cfg=$(git config --local --get init.defaultBranch 2>/dev/null || true)
  if [ -n "$local_cfg" ]; then
    printf '%s\n' "$local_cfg"
    return 0
  fi

  if git show-ref --verify --quiet refs/heads/main 2>/dev/null; then
    printf 'main\n'
    return 0
  fi
  if git show-ref --verify --quiet refs/heads/master 2>/dev/null; then
    printf 'master\n'
    return 0
  fi

  cfg=$(git config --get init.defaultBranch 2>/dev/null || true)
  if [ -n "$cfg" ]; then
    printf '%s\n' "$cfg"
    return 0
  fi
  printf 'main\n'
}

resolve_protected_branches() {
  raw="${PF_PROTECTED_BRANCHES:-}"
  if [ -z "$raw" ]; then
    raw=$(git config --get project-forge.protectedBranches 2>/dev/null || true)
  fi
  if [ -n "$raw" ]; then
    printf '%s\n' "$raw" | tr ',;' '  '
    return 0
  fi
  resolve_default_branch
}

protected_branches=$(resolve_protected_branches)
zero_sha40="0000000000000000000000000000000000000000"
zero_sha64="0000000000000000000000000000000000000000000000000000000000000000"

while IFS=' ' read -r local_ref local_sha remote_ref remote_sha || [ -n "${local_ref:-}" ]; do
  [ -z "${local_ref:-}" ] && continue

  case "${local_sha:-}" in
    "$zero_sha40"|"$zero_sha64")
      continue
      ;;
  esac
  if [ "$local_ref" = "(delete)" ]; then
    continue
  fi

  matched_branch=""
  for pb in $protected_branches; do
    [ -z "$pb" ] && continue
    if [ "${remote_ref:-}" = "refs/heads/${pb}" ]; then
      matched_branch="$pb"
      break
    fi
  done

  if [ -n "$matched_branch" ]; then
    blocked_ref="refs/heads/${matched_branch}"
    printf '错误：禁止直接推送到受保护分支 %s（%s）。\n' "$matched_branch" "$blocked_ref" >&2
    printf '[NEXT STEP] 请先切入独立任务分支/工作树，完成后发起评审合并：\n' >&2
    if [ -f ".agents/skills/dev-flow/scripts/flow.mjs" ]; then
      printf '  1. node .agents/skills/dev-flow/scripts/flow.mjs start --task <任务ID> --slug <短标识> --case <1|2|3|4|5>\n' >&2
      printf '  2. 完成后依次执行：finalize -> verify -> submit（node .agents/skills/dev-flow/scripts/flow.mjs submit --task <任务ID>）\n' >&2
    elif [ -f ".agents/skills/pf-run.mjs" ]; then
      printf '  1. node .agents/skills/pf-run.mjs flow start --task <任务ID> --slug <短标识> --case <1|2|3|4|5>\n' >&2
      printf '  2. 完成后依次执行：finalize -> verify -> submit（node .agents/skills/pf-run.mjs flow submit --task <任务ID>）\n' >&2
    else
      printf '  1. 切换新分支：git switch -c feat/<短标识>（或 fix/<短标识>）\n' >&2
      printf '  2. 本地跑通全部门禁后再推送新分支并提交评审合流\n' >&2
    fi
    printf '  （仅紧急情况或人工确认直推时，可临时设置 PF_ALLOW_DIRECT_PUSH=1 后重试）\n' >&2
    exit 1
  fi
done

case "${PF_SKIP_LOCAL_HOOKS:-}" in
  1|true|yes)
    exit 0
    ;;
esac

hook_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
local_hook="${hook_dir}/pre-push.local"
if [ -f "$local_hook" ]; then
  if [ -x "$local_hook" ]; then
    "$local_hook" "$@"
  else
    sh "$local_hook" "$@"
  fi
fi

exit 0
