# QQ Music API — Cloudflare Workers + Durable Objects patch

This patch adds a Cloudflare Worker host for the existing `@yakult-green-tea/qq-music-api` 3.3.9 source tree. It leaves the existing Vercel entry (`api/qq.ts`), `vercel.json`, and all existing source files untouched.

## Added files

- `worker/index.ts` — Worker entry; preserves the existing root API paths and adds CORS/OPTIONS handling.
- `worker/qq.ts` — adapts the package's Serverless API and injects the Durable Object MQTT relay.
- `worker/qqQrChannel.ts` — Durable Object that holds the temporary MQTT WebSocket for QQ / QQ Music App QR login.
- `wrangler.jsonc` — Worker entry and Durable Object binding/migration.

## Compatibility note

The repository's current `package.json` is version 3.3.9 and already exports both `./serverless` and `./mqtt`. The Worker imports those exports. Run the existing `npm run build:js` first because those package exports resolve to generated `dist-esm` files.

## Deploy

1. Copy the added `worker/` folder and `wrangler.jsonc` into the root of the existing repository. Do not delete or replace `api/qq.ts` or `vercel.json`.
2. In the repository root, run: 

   ```powershell
   npm ci
   npm run build:js
   npx wrangler@latest login
   npx wrangler@latest deploy
   ```

   The first deploy creates the Worker and its Durable Object class/migration.
3. Add the secret to the newly created Worker: 

   ```powershell
   npx wrangler@latest secret put QQ_SESSION_SECRET
   ```

   When prompted, enter the same secret already configured in Vercel if you want to preserve the ability to validate existing sealed sessions. Do not paste the secret into chat or commit it to Git. If `QQ_SESSION_SECRET_PREVIOUS` is configured in Vercel, add it as a second Worker secret with `npx wrangler@latest secret put QQ_SESSION_SECRET_PREVIOUS`.
4. The three non-secret playback/login flags are already included in `wrangler.jsonc` with the same values as the existing Vercel project:
   - `QQ_PLAYBACK_HINTS_ENABLED=true`
   - `QQ_PLAYBACK_FALLBACK_ENABLED=true`
   - `QQ_PTLOGIN_HTTP_ENABLED=true`
5. Test the Worker URL: 

   ```text
   https://YOUR-WORKER.workers.dev/login/channels
   ```

   Expected `data.channels` includes `qq`, `wechat`, and `qqmusic` when the Durable Object binding and `QQ_SESSION_SECRET` are active.
6. Only after login testing succeeds, test a known playable song. An enabled `qqmusic` channel confirms the MQTT relay is wired; it does not guarantee QQ's upstream will return a playback URL for every song.

## Rollback

The Vercel deployment remains unchanged. To roll back, point TFPhone's QQ API base URL back to the existing Vercel domain. No TFPhone source change or APK rebuild is part of this patch.
