#!/bin/bash
INPUT=$(cat)
FILE_PATH=$(echo "$INPUT" | jq -r '.tool_input.file_path // empty')
[[ -z "$FILE_PATH" || ! -f "$FILE_PATH" ]] && exit 0
cd "$CLAUDE_PROJECT_DIR" || exit 0
[[ -d node_modules ]] || exit 0

npx --no-install prettier --write --ignore-unknown "$FILE_PATH" >/dev/null 2>&1
case "$FILE_PATH" in
  *.ts|*.tsx)
    OUT=$(npx --no-install eslint --fix "$FILE_PATH" 2>&1)
    if [[ $? -ne 0 ]]; then
      echo "ESLint problems in $FILE_PATH:" >&2
      echo "$OUT" | tail -20 >&2
      exit 2
    fi
    ;;
esac
exit 0
