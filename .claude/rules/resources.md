---
paths:
  - "apps/game/scripts/**"
  - "apps/game/src/**"
  - "apps/api/**"
---

# Use resources wisely

Headless Chromium renders in software, so one leftover browser can pin several CPU cores. Orphaned browsers and dev servers have already caused that. These rules keep runs cheap and cleaned up.

- **Kill what you start.** Every Vite, browser, or server process a script or agent launches must be stopped in a `finally` block or an exit handler, including on crash and Ctrl+C. Never leave one running after the task ends.
- **Check for leftovers.** After a browser or dev-server run, confirm none remain: `pgrep -fl chrome-headless-shell` and `lsof -iTCP:3500 -sTCP:LISTEN` should print nothing. Stop only the processes you started, by PID. Do not kill other processes unless the user asks.
- **One headless browser at a time.** Run browser checks sequentially, never in parallel. Give each run a timeout.
- **Use the lightest scene that proves the point.** Do not run `?scene=stress` or `?units=N` with large N in automated checks unless the check is about performance. Use `measure-units` for cost numbers, and treat headless frame times as relative only, not as real-GPU numbers.
- **No polling loops.** Wait on a condition with a bounded timeout, not with a tight loop that re-evaluates in the browser.
- **Keep dev state small.** Stop `pnpm dev` and the co-op server when the session is over. Do not leave watchers running.
