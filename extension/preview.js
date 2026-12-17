const v = require('vscode');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { safeFile } = require('./engine');
const types = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
};
let server;
function close() {
  server?.close();
  server = undefined;
}
async function open(root) {
  const files = await v.workspace.findFiles(
    new v.RelativePattern(v.workspace.workspaceFolders[0], '**/*.html'),
    '**/{node_modules,.git}/**',
    100,
  );
  const running = '输入本机开发服务器地址';
  const choice = await v.window.showQuickPick(
    [...files.map((uri) => path.relative(root, uri.fsPath).split(path.sep).join('/')), running],
    { title: '选择预览入口' },
  );
  if (!choice) return;
  if (choice === running) {
    const url = await v.window.showInputBox({ value: 'http://localhost:5173', prompt: '本机开发服务地址' });
    if (!url) return;
    const parsed = new URL(url);
    if (
      !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname) ||
      !['http:', 'https:'].includes(parsed.protocol)
    )
      throw Error('请使用本机 HTTP 服务。');
    return v.commands.executeCommand('simpleBrowser.show', parsed.toString());
  }
  close();
  const prefix = '/' + randomUUID() + '/';
  server = http.createServer((req, res) => {
    try {
      const pathname = decodeURIComponent(req.url.split('?')[0]);
      if (!pathname.startsWith(prefix) || req.method !== 'GET') throw Error();
      const file = safeFile(root, pathname.slice(prefix.length));
      const type = types[path.extname(file).toLowerCase()];
      if (!type || !fs.statSync(file).isFile()) throw Error();
      res.writeHead(200, {
        'Content-Type': type,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
      });
      fs.createReadStream(file)
        .on('error', () => res.destroy())
        .pipe(res);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const url =
    'http://127.0.0.1:' +
    server.address().port +
    prefix +
    choice.split('/').map(encodeURIComponent).join('/');
  return v.commands.executeCommand('simpleBrowser.show', url);
}
module.exports = { open, close };
