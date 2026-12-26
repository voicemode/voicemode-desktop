import { build } from 'esbuild'
import { gatherBuildInfo } from '../../../bin/build/gather-version-info.js'

const isProduction = process.env['NODE_ENV'] === 'production'
const isMinify = process.argv.indexOf('-m') !== -1
const BuildInfoString = JSON.stringify(await gatherBuildInfo())

await build({
  bundle: true,
  sourcemap: true,
  format: 'esm',
  platform: 'node',
  outdir: 'bundle_out',
  minify: isMinify || isProduction,
  external: [
    // all dependencies not listed here can go to dev dependencies because they get bundled
    'electron',
    '@deltachat/jsonrpc-client',
    '@deltachat/stdio-rpc-server',
    'mime-db',
    'mime-types',
    'isomorphic-ws',
  ],
  entryPoints: ['src/index.ts'],
  treeShaking: false,
  inject: ['src/cjs-shim.ts'],
  define: {
    BUILD_INFO_JSON_STRING: `"${BuildInfoString.replace(/"/g, '\\"')}"`,
    'process.env.NODE_ENV': isProduction ? '"production"' : '"development"',
    // fm: fixed here, at the build: whoever starts the app has no say in it
    'process.env.FM_TEST_BUILD':
      process.env['FM_TEST_BUILD'] === '1' ? 'true' : 'false',
  },
})

console.log(BuildInfoString)
