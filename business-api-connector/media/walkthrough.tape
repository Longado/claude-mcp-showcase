# Records the walkthrough video. Run from the business-api-connector folder after `npm install && npm run build`:
#   vhs media/walkthrough.tape
# Needs: vhs, Claude Code (`claude`) logged in. Runs a real `claude -p` (uses your Claude plan).

Output media/walkthrough.mp4
Output media/walkthrough.gif

Set Shell "bash"
Set FontSize 18
Set Width 1600
Set Height 1000
Set Padding 28
Set Theme "Catppuccin Mocha"
Set TypingSpeed 22ms
Set WaitTimeout 180s

Hide
  # Neutral prompt, fictional mock API on 127.0.0.1, and keep this run isolated from
  # any other MCP servers or personal settings on the recording machine.
  Type "export PS1='$ ' PS2='  '; set +m"
  Enter
  Type "alias claude='claude --strict-mcp-config --setting-sources project --no-session-persistence'"
  Enter
  Type "QUIET=1 node mock-api/server.mjs & sleep 0.5; clear"
  Enter
  Sleep 1s
Show

Sleep 800ms
Type "claude -p 'Which customers have overdue invoices over $1,000? Draft a polite follow-up for the largest one and add a note to their account that we followed up. Keep it short.' \"
Enter
Type "  --mcp-config example.mcp.json --allowedTools 'mcp__internal-api' \"
Enter
Type "  --output-format stream-json --verbose | node scripts/show.mjs"
Sleep 600ms
Enter

# Wait for the shell prompt to come back, then let the answer sit on screen.
Wait@180s /^\$\s*$/
Sleep 10s

# Check the note really landed in the API.
Hide
  Type "clear"
  Enter
Show
Type "curl -s -H 'Authorization: Bearer sample-token' 127.0.0.1:4010/customers/cus_102/notes"
Sleep 400ms
Enter
Sleep 6s

Hide
  Type "kill %1"
  Enter
