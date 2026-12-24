#!/bin/bash
INPUT=$(cat)
COMMAND=$(echo "$INPUT" | jq -r '.tool_input.command // empty')
[[ -z "$COMMAND" ]] && exit 0
echo "$COMMAND" | grep -Eq '(^|[^a-z-])git([[:space:]]+-C[[:space:]]+[^[:space:]]+)?[[:space:]]' || exit 0

block() {
  echo "Blocked: $1" >&2
  exit 2
}

if echo "$COMMAND" | grep -Eq 'git[[:space:]]+(merge|rebase|reset|filter-branch|filter-repo)([[:space:]]|$)'; then
  block "merge, rebase and reset are for the developer. Leave history changes to them."
fi
if echo "$COMMAND" | grep -Eq 'git[[:space:]]+push.*([[:space:]](-f|--force|--force-with-lease|--delete|-d|--mirror)([[:space:]=]|$)|[[:space:]]\+[^[:space:]]+|[[:space:]]:[^[:space:]]+)'; then
  block "force pushes and remote branch deletions are not allowed."
fi
if echo "$COMMAND" | grep -Eq 'git[[:space:]]+branch[[:space:]].*(-D|--delete[[:space:]]+--force)'; then
  block "force-deleting branches is not allowed."
fi
if echo "$COMMAND" | grep -Eq 'git[[:space:]]+(commit|push)([[:space:]].*)?[[:space:]]--no-verify'; then
  block "--no-verify skips the checks. Fix the failing check instead."
fi
if echo "$COMMAND" | grep -Eiq 'co-authored-by:[^"]*(claude|anthropic)|generated with \[?claude'; then
  block "no Claude attribution in commits or PRs. Remove the Co-Authored-By / Generated-with line."
fi
if echo "$COMMAND" | grep -Eq 'git[[:space:]]+push([[:space:]].*)?[[:space:]](origin[[:space:]]+)?(HEAD:)?(main|master)([[:space:]]|$)'; then
  block "never push to main. Push a feature branch; the developer merges."
fi
if echo "$COMMAND" | grep -Eq 'git[[:space:]]+(commit|push)([[:space:]]|$)'; then
  BRANCH=$(git -C "${CLAUDE_PROJECT_DIR:-.}" branch --show-current 2>/dev/null)
  if [[ "$BRANCH" == "main" || "$BRANCH" == "master" ]]; then
    block "you are on $BRANCH. Create a feature branch first (git switch -c <type>/<short-name>)."
  fi
fi
exit 0
