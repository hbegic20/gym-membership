import { spawn } from 'node:child_process';
import { context } from 'esbuild';

const watch = process.argv.includes('--watch');

const bundleWorkspacePackagesOnly = {
  name: 'bundle-workspace-packages-only',
  setup(builder) {
    builder.onResolve({ filter: /^[^./]/ }, (args) =>
      args.path.startsWith('@gym/') ? undefined : { path: args.path, external: true },
    );
  },
};

let server;
const restartServer = {
  name: 'restart-server',
  setup(builder) {
    builder.onEnd((result) => {
      if (result.errors.length > 0) {
        return;
      }
      server?.kill('SIGTERM');
      server = spawn(process.execPath, ['--enable-source-maps', 'dist/main.js'], {
        stdio: 'inherit',
      });
    });
  },
};

const builder = await context({
  entryPoints: ['src/main.ts', 'src/openapi.ts'],
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  logLevel: 'info',
  plugins: watch ? [bundleWorkspacePackagesOnly, restartServer] : [bundleWorkspacePackagesOnly],
});

if (watch) {
  await builder.watch();
} else {
  await builder.rebuild();
  await builder.dispose();
}
