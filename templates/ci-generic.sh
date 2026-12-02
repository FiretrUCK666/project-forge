#!/bin/sh
# project-forge: generated from templates/ci-generic.sh
# Cross-platform POSIX /bin/sh CI check script for generic Git remotes or local runners.

set -eu

run_step() {
  step_label="$1"
  shift
  printf '== %s ==\n' "$step_label"
  "$@"
}

run_ci_checks() {
  # TODO(1): replace placeholder commands with real project checks
  printf '%s\n' 'TODO: replace <安装命令> / <构建命令> / <测试命令> with real project checks' >&2
  return 2
}

run_ci_checks
