// Static, loopback-only launcher. No package installation or working directory required.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createReadStream, readdirSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { pipeline } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = fileURLToPath(new URL('../dist/', import.meta.url))
const host = '127.0.0.1'
const types = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', avif: 'image/avif', ico: 'image/x-icon', gif: 'image/gif',
  wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4',
  aac: 'audio/aac', flac: 'audio/flac', mp4: 'video/mp4', webm: 'video/webm',
  woff: 'font/woff', woff2: 'font/woff2', glb: 'model/gltf-binary', env: 'application/octet-stream',
  wasm: 'application/wasm', json: 'application/json', txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
}

async function main() {
  const { values } = parseArgs({ options: {
    port: { type: 'string' }, open: { type: 'boolean' }, help: { type: 'boolean' },
  } })
  if (values.help) return console.log('node tools/serve.mjs [--open] [--port 4173]')
  const requested = values.port ?? '4173'
  if (!/^\d+$/.test(requested) || Number(requested) > 65535)
    throw new Error('--port 값은 0에서 65535 사이의 정수여야 합니다.')

  // URLs only select entries from this index. Never open a path supplied by a client.
  const files = new Map()
  const hash = createHash('sha256').update(root)
  function index(folder, prefix) {
    for (const file of readdirSync(folder, { withFileTypes: true })) {
      if (file.name.startsWith('.') || file.isSymbolicLink()) continue
      const path = join(folder, file.name)
      const route = prefix + '/' + file.name
      if (file.isDirectory()) index(path, route)
      const mime = types[extname(file.name).slice(1).toLowerCase()]
      if (!file.isFile() || !mime) continue
      const {size, mtimeMs} = statSync(path)
      files.set(route, { path, mime, size })
      hash.update(JSON.stringify([route, size, mtimeMs]))
    }
  }
  try {
    index(root, '')
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  if (!files.has('/index.html'))
    throw new Error('dist/index.html이 없습니다. 실행본 전체를 압축 해제하거나 소스에서 npm ci 후 npm run build를 실행하세요.')

  const id = hash.digest('hex')
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    const { port } = server.address()
    const name = req.headers.host
    if (name !== host + ':' + port && name !== 'localhost:' + port &&
        !(port === 80 && (name === host || name === 'localhost')))
      return res.writeHead(403).end()
    if (req.method !== 'GET' && req.method !== 'HEAD')
      return res.writeHead(405, { Allow: 'GET, HEAD' }).end()
    let route
    try {
      route = decodeURIComponent(req.url.split('?')[0])
    } catch {
      return res.writeHead(400).end()
    }
    const file = files.get(route === '/' || route === '/three.html' ? '/index.html' : route)
    if (!file) return res.writeHead(404).end()
    if (route === '/') res.setHeader('X-POKUSF', id)
    res.writeHead(200, { 'Content-Type': file.mime, 'Content-Length': file.size })
    if (req.method === 'HEAD') return res.end()
    pipeline(createReadStream(file.path), res, () => {}) // Also closes the file on tab close.
  })

  let url
  for (let port = Number(requested); ; port++) {
    try {
      server.listen(port, host)
      await once(server, 'listening')
      url = 'http://' + host + ':' + server.address().port + '/'
      break
    } catch (error) {
      if (error.code !== 'EADDRINUSE' && error.code !== 'EACCES') throw error
      url = 'http://' + host + ':' + port + '/'
      if (error.code === 'EADDRINUSE') {
        const res = await fetch(url, {
          method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(750),
        }).catch(() => undefined)
        if (res?.headers.get('X-POKUSF') === id) break
      }
      if (values.port !== undefined || port >= 4182)
        throw new Error('포트를 사용할 수 없습니다. node tools/serve.mjs --port 0 으로 빈 포트를 선택하세요.')
    }
  }
  console.log('POKUSF  ·  ' + url)
  if (server.listening) console.log('플레이 중에는 이 창을 열어 두세요. 종료하려면 Ctrl+C를 누르세요.')
  if (values.open) {
    const win = process.platform === 'win32'
    const cmd = win ? join(process.env.SystemRoot, 'System32', 'rundll32.exe')
      : process.platform === 'darwin' ? 'open' : 'xdg-open'
    const args = win ? ['url.dll,FileProtocolHandler', url] : [url]
    const browser = spawn(cmd, args, { detached: true, windowsHide: true, stdio: 'ignore' })
    browser.on('error', () => console.log('브라우저 주소창에 위 주소를 입력하세요.'))
    browser.unref()
  }
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
