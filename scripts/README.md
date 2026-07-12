# TestSpec Scripts

Utility scripts for TestSpec maintenance and development.

## Build

The build pipeline lives in `scripts/build/`:

| Step | Command | Output |
|------|---------|--------|
| Full build | `npm run build` | Runtime + web console + static assets |
| Runtime only | `npm run build:runtime` | `dist/` CLI, gateway, Electron host |
| Web console | `npm run build:web` | `dist/client/web/*.js` and static assets |
| Static assets | `npm run build:assets` | HTML/CSS copies for renderer and web |
| Verify outputs | `npm run build:verify` | Fails if required artifacts are missing |

`tsconfig.json` compiles the Node/Electron runtime. `tsconfig.web.json` compiles the browser web console and `browser-rpc-client.ts`.

## postinstall.js

Post-installation script that runs after package installation.

## pack-version-check.mjs

Validates package version consistency before publishing.
