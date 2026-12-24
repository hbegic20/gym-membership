#!/bin/bash
INPUT=$(cat)
FILE_PATH=$(echo "$INPUT" | jq -r '.tool_input.file_path // empty')
FILE_PATH="${FILE_PATH//\\//}"

for pattern in "/.env" ".env.local" ".env.production" "pnpm-lock.yaml" "/.git/"; do
  if [[ "$FILE_PATH" == *"$pattern"* && "$FILE_PATH" != *".env.example"* ]]; then
    echo "Blocked: $FILE_PATH is protected ($pattern). Ask the developer to change it." >&2
    exit 2
  fi
done

if [[ "$FILE_PATH" == *"packages/db/migrations/"* && -f "$FILE_PATH" ]]; then
  if git -C "${CLAUDE_PROJECT_DIR:-.}" ls-files --error-unmatch "$FILE_PATH" >/dev/null 2>&1; then
    echo "Blocked: $FILE_PATH is a committed migration and may already be applied. Change the Drizzle schema and run 'pnpm --filter db generate' instead." >&2
    exit 2
  fi
fi
exit 0
