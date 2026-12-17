const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

function executable(name) {
  const windows = process.platform === 'win32';
  const dirs = [
    ...(process.env.PATH || '').split(path.delimiter),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    path.join(os.homedir(), '.local', 'bin'),
    path.join(process.env.APPDATA || os.homedir(), 'npm'),
  ];
  for (const dir of dirs.filter(path.isAbsolute)) {
    const choices = [path.join(dir, name + (windows ? '.exe' : ''))];
    if (windows) {
      const vendor = path.join(dir, 'node_modules');
      choices.push(
        name === 'codex'
          ? path.join(
              vendor,
              '@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe',
            )
          : path.join(vendor, '@github/copilot/node_modules/@github/copilot-win32-x64/copilot.exe'),
      );
    }
    for (const file of choices) if (fs.existsSync(file)) return file;
  }
  throw new Error('请先安装 ' + name + ' CLI，登录后重启 Caelum。');
}

function teamConfig() {
  const entries = fs
    .readFileSync(path.join(os.homedir(), 'team-gateway.env'), 'utf8')
    .split(/\r?\n/)
    .filter((line) => /^ANTHROPIC_(MODEL|AUTH_TOKEN|BASE_URL)=/.test(line))
    .map((line) => [
      line.split('=')[0],
      line
        .slice(line.indexOf('=') + 1)
        .trim()
        .replace(/^['"]|['"]$/g, ''),
    ]);
  const config = Object.fromEntries(entries);
  return {
    endpoint: config.ANTHROPIC_BASE_URL,
    model: config.ANTHROPIC_MODEL,
    key: config.ANTHROPIC_AUTH_TOKEN,
  };
}

function cliOptions(settings, env = process.env) {
  if (settings.provider !== 'codex' || !settings.isolated) return {};
  const home = path.join(os.homedir(), '.caelum-ide', 'codex');
  return { env: { ...env, CODEX_HOME: home } };
}
function cli(settings, text, signal) {
  const name = settings.provider;
  const args =
    name === 'codex'
      ? ['exec', '--skip-git-repo-check', '--ephemeral', '--sandbox', 'read-only', '--color', 'never', '-']
      : [
          '--silent',
          '--no-ask-user',
          '--deny-tool=write',
          '--deny-tool=shell',
          '--deny-tool=read',
          '-p',
          text.slice(0, 27000),
        ];
  return new Promise((resolve, reject) => {
    const proc = spawn(executable(name), args, {
      cwd: os.tmpdir(),
      windowsHide: true,
      signal,
      ...cliOptions(settings),
    });
    let output = '';
    proc.stdout.setEncoding('utf8').on('data', (chunk) => (output += chunk));
    proc.stderr.resume();
    proc.on('error', reject);
    proc.stdin.on('error', () => {});
    proc.stdin.end(name === 'codex' ? text : '');
    proc.on('close', (code) => {
      if (code || !output.trim()) reject(new Error(name + ' 调用失败，请检查 CLI 登录状态和账户额度。'));
      else resolve(output.trim());
    });
  });
}

async function generate(settings, prompt, signal) {
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(240000)]);
  if (['codex', 'copilot'].includes(settings.provider)) return cli(settings, prompt, timeout);
  const team = settings.provider === 'team';
  const { endpoint, key, model } = team ? teamConfig() : settings;
  const url = new URL(endpoint.replace(/\/+$/, '') + (team ? '/v1/messages' : '/chat/completions'));
  if (url.protocol !== 'https:' && !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
    throw Error('远程接口需要 HTTPS。');
  const headers = { 'content-type': 'application/json' };
  if (key) headers.Authorization = 'Bearer ' + key;
  if (team) headers['anthropic-version'] = '2023-06-01';
  const response = await fetch(url, {
    method: 'POST',
    headers,
    signal: timeout,
    redirect: 'error',
    body: JSON.stringify({ model, max_tokens: 8192, messages: [{ role: 'user', content: prompt }] }),
  });
  if (!response.ok) throw Error('模型请求失败 HTTP ' + response.status + '，请检查接口、授权和模型名称。');
  const data = await response.json();
  const answer = team
    ? data.content
        .filter((x) => x.type === 'text')
        .map((x) => x.text)
        .join('\n')
    : data.choices[0].message.content;
  if (!answer?.trim()) throw Error('模型返回空内容。');
  return answer;
}

function safeFile(root, name) {
  if (typeof name !== 'string' || !name || /[:\\\x00-\x1f]/.test(name) || path.isAbsolute(name))
    throw Error('无效路径');
  let file = root;
  for (const part of name.split('/')) {
    if (
      !part ||
      part === '.' ||
      part === '..' ||
      /[. ]$/.test(part) ||
      /^(\.git|\.env.*|\.ssh|\.vscode|\.claude|\.codex|node_modules|\.npmrc|\.netrc|\.aws|\.caelum|.*\.(key|pem|pfx))$/i.test(
        part,
      )
    )
      throw Error('受保护的路径：' + name);
    file = path.join(file, part);
    try {
      if (fs.lstatSync(file).isSymbolicLink()) throw Error('不支持链接：' + name);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return file;
}

function parseProposal(raw, root, context) {
  const result = JSON.parse(raw.replace(/^ *\x60{3}(json)?\s*/i, '').replace(/\s*\x60{3}\s*$/, ''));
  if (!Array.isArray(result.files) || !result.files.length || result.files.length > 15)
    throw Error('没有可审查的文件，建议缩小任务或添加相关文件。');
  const seen = new Set();
  return result.files
    .map(({ path: name, content }) => {
      const file = safeFile(root, name);
      if (typeof content !== 'string' || seen.has(file.toLowerCase())) throw Error('文件重复或内容无效');
      seen.add(file.toLowerCase());
      const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
      if (before !== null && (!Object.hasOwn(context, name) || context[name] !== before))
        throw Error('请添加该文件或重新读取最新内容：' + name);
      const newline = before?.match(/\r?\n/)?.[0];
      const after = newline ? content.replace(/\r?\n/g, newline) : content;
      return { name, before, after };
    })
    .filter((x) => x.before !== x.after);
}

module.exports = { generate, safeFile, parseProposal, executable, teamConfig, cliOptions };
