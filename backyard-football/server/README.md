# Backyard Football live games

The small Cloudflare Worker that connects two phones when someone taps **Play a friend**. Each game is one Durable Object that passes messages between the two phones and remembers the last down, so a dropped connection picks the game back up. Games are deleted three hours after the last play. No passwords or keys are stored here.

Cloudflare deploys it from this folder. Settings for the build:

- Project name: `backyard-football` (must match `name` in `wrangler.jsonc`)
- Root directory: `backyard-football/server`
- Build command: leave empty
- Deploy command: `npx wrangler deploy`

To run it on a computer: `npm install`, then `npm run dev`.
