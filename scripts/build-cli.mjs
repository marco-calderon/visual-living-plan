import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))

/**
 * Build dist/ for `bun run build`. `desktop:stage` puts it in the Mac app.
 *
 * 1. Install build tools into this package if they are missing
 * 2. Compile TypeScript
 * 3. Copy the favicon and install icons into dist/
 * 4. Bundle the Vite client
 */
function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
  })
  if (result.error) {
    console.error(result.error.message)
    process.exit(1)
  }
  if (result.status !== 0) process.exit(result.status ?? 1)
}

const tsc = join(root, 'node_modules/typescript/lib/tsc.js')
const vite = join(root, 'node_modules/vite/bin/vite.js')

// 1. Build tools
if (!existsSync(tsc) || !existsSync(vite)) {
  run('bun', ['install', '--ignore-scripts'])
}

// 2. TypeScript → dist/
run(process.execPath, [tsc, '-p', join(root, 'tsconfig.json')])

// 3. Favicon, plan CSS, and the browser shell worker next to the compiled CLI
run('bun', [
  'build',
  join(root, 'src/shellWorker.ts'),
  '--outfile',
  join(root, 'src/shellWorker.js'),
  '--target',
  'browser',
  '--format',
  'esm',
  '--banner',
  '// Generated from src/shellWorker.ts. Do not edit.',
])
copyFileSync(join(root, 'src/favicon.png'), join(root, 'dist/favicon.png'))
cpSync(join(root, 'public/icons'), join(root, 'dist/icons'), { recursive: true })
copyFileSync(join(root, 'src/planPage.css'), join(root, 'dist/planPage.css'))
copyFileSync(join(root, 'src/shellWorker.js'), join(root, 'dist/shellWorker.js'))

// 4. Client bundle
run(process.execPath, [vite, 'build', '--config', join(root, 'vite.client.config.ts')])
