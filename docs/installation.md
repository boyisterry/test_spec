# Installation

## Prerequisites

- **Node.js 20.19.0 or higher** — Check your version: `node --version`

## Package Managers

### npm

```bash
npm install -g testspec@latest
```

### pnpm

```bash
pnpm add -g testspec@latest
```

### yarn

```bash
yarn global add testspec@latest
```

### bun

Bun can install TestSpec globally, but TestSpec currently runs on Node.js.
You still need Node.js 20.19.0 or higher available on `PATH`.

```bash
bun add -g testspec@latest
```

## Verify Installation

```bash
testspec --version
```

## Next Steps

After installing, initialize TestSpec in your project:

```bash
cd your-project
testspec init
```

See [Getting Started](getting-started.md) for a full walkthrough.
