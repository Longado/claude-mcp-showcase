# Screen recording for the README / gig gallery.
# Render from the database-connector folder:  vhs media/walkthrough.tape
# Needs: claude (logged in), node, the sample DB (npm run seed).

Output media/walkthrough.mp4
Output media/walkthrough.gif

Set Shell "bash"
Set FontSize 19
Set Width 1440
Set Height 1040
Set Padding 28
Set LineHeight 1.25
Set Theme "Catppuccin Mocha"
Set TypingSpeed 35ms
Set WaitTimeout 180s

Hide
Type "export PS1='\[\e[1;35m\]shop-data\[\e[0m\] \$ ' && clear"
Enter
Sleep 500ms
Show

Sleep 800ms
Type "cat .mcp.json   # Claude Code config: one local MCP server"
Enter
Sleep 2.5s

Type `./scripts/ask.sh "Who were our top 5 customers by revenue last month, and what did they mainly buy?"`
Sleep 600ms
Enter

Wait /shop-data \$\s*$/
Sleep 14s
