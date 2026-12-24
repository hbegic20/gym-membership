#!/bin/bash
INPUT=$(cat)
COMMAND=$(echo "$INPUT" | jq -r '.tool_input.command // empty')
[[ -z "$COMMAND" ]] && exit 0

WITHOUT_EXAMPLE="${COMMAND//.env.example/}"
if echo "$WITHOUT_EXAMPLE" | grep -Eq "(^|[[:space:]/'\"=<])\.env(\.[a-z]+)?([[:space:]'\";|&)>]|$)"; then
  echo "Blocked: this command touches a .env file, which may hold secrets. Ask the developer to run it." >&2
  exit 2
fi
exit 0
