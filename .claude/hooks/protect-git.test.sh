#!/bin/bash
HOOK="$(dirname "$0")/protect-git.sh"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

git init -q -b main "$WORK/on main"
git init -q -b feat/x "$WORK/on feature"
MAIN="$WORK/on main"
FEATURE="$WORK/on feature"
failures=0

check() {
  local expected="$1" cwd="$2" command="$3" input actual
  input=$(jq -n --arg command "$command" --arg cwd "$cwd" '{tool_input: {command: $command}, cwd: $cwd}')
  if echo "$input" | CLAUDE_PROJECT_DIR="$MAIN" "$HOOK" 2>/dev/null; then actual=allow; else actual=block; fi
  if [[ "$actual" != "$expected" ]]; then
    echo "FAIL ($expected expected, got $actual): cwd=$(basename "$cwd") $command"
    failures=$((failures + 1))
  fi
}

check block "$MAIN" 'git commit -m "feat: x"'
check allow "$FEATURE" 'git commit -m "feat: x"'
check allow "$MAIN" "cd \"$FEATURE\" && git commit -m \"feat: x\""
check block "$FEATURE" "cd \"$MAIN\" && git commit -m \"feat: x\""
check block "$MAIN" "cd \"$FEATURE\"; cd \"$MAIN\" && git commit -m \"feat: x\""
check allow "$MAIN" "git -C \"$FEATURE\" commit -m \"feat: x\""
check block "$FEATURE" "git -C \"$MAIN\" push -u origin x"
check allow "$FEATURE" $'git commit -m "feat: x\n\n- cd into main is mentioned here"'
check block "$FEATURE" "git -C \"$FEATURE\" rebase main"
check block "$FEATURE" 'git push --force origin feat/x'
check block "$FEATURE" "git -C \"$FEATURE\" push --force origin feat/x"
check block "$FEATURE" 'git push origin main'
check block "$FEATURE" 'git commit --no-verify -m "feat: x"'
check allow "$MAIN" 'git status'
check allow "$MAIN" 'pkill -f "next dev"'

if [[ $failures -gt 0 ]]; then
  echo "$failures hook case(s) failed"
  exit 1
fi
echo "all hook cases passed"
