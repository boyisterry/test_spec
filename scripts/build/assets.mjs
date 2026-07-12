import { cpSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

export const staticAssetBundles = [
  {
    name: 'desktop-renderer',
    copies: [
      {
        from: 'src/client/renderer/index.html',
        to: 'dist/client/renderer/index.html',
      },
      {
        from: 'src/client/renderer/styles.css',
        to: 'dist/client/renderer/styles.css',
      },
    ],
  },
  {
    name: 'web-console',
    copies: [
      {
        from: 'src/client/web/index.html',
        to: 'dist/client/web/index.html',
      },
      {
        from: 'src/client/web/styles.css',
        to: 'dist/client/web/styles.css',
      },
    ],
  },
];

export function copyStaticAssets(rootDir = process.cwd()) {
  for (const bundle of staticAssetBundles) {
    for (const copy of bundle.copies) {
      const source = path.join(rootDir, copy.from);
      const target = path.join(rootDir, copy.to);
      if (!existsSync(source)) {
        throw new Error(`Missing static asset source for ${bundle.name}: ${copy.from}`);
      }
      mkdirSync(path.dirname(target), { recursive: true });
      cpSync(source, target);
    }
  }
}
