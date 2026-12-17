const v = require('vscode');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
let worker;
function stop() {
  worker?.kill();
}
function mouse(mode, steps = []) {
  if (process.platform !== 'win32') throw Error('当前录制器仅支持 Windows。');
  if (worker) throw Error('已有桌面操作进行中。');
  return v.window.withProgress(
    {
      location: v.ProgressLocation.Notification,
      cancellable: true,
      title: mode === 'record' ? '正在记录鼠标点击 · 按 Esc 完成' : '正在回放 · 按 Esc 中断',
    },
    (_, token) =>
      new Promise((resolve, reject) => {
        const exe = path.join(
          process.env.SystemRoot,
          'System32',
          'WindowsPowerShell',
          'v1.0',
          'powershell.exe',
        );
        const proc = spawn(
          exe,
          ['-NoProfile', '-NonInteractive', '-File', path.join(__dirname, 'mouse.ps1'), mode],
          { windowsHide: true },
        );
        worker = proc;
        const cancel = token.onCancellationRequested(() => proc.kill());
        let data = '';
        proc.stdout.on('data', (chunk) => (data += chunk));
        proc.stderr.resume();
        proc.stdin.on('error', () => {});
        proc.stdin.end(JSON.stringify(steps));
        proc.on('error', reject);
        proc.on('close', (code) => {
          worker = undefined;
          cancel.dispose();
          if (code === 2 || token.isCancellationRequested) return resolve(null);
          if (code) return reject(Error('Windows 鼠标服务无法启动，请检查 PowerShell 脚本策略。'));
          resolve(data);
        });
      }),
  );
}
function directory(ctx) {
  const dir = path.join(ctx.globalStorageUri.fsPath, 'recordings');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
async function choose(ctx) {
  const dir = directory(ctx);
  const names = fs.readdirSync(dir).filter((name) => name.endsWith('.json'));
  if (!names.length) throw Error('先录制一个桌面技能。');
  const name = await v.window.showQuickPick(names, { title: '选择录制的桌面技能' });
  return name && path.join(dir, name);
}
async function record(ctx) {
  const name = await v.window.showInputBox({
    prompt: '桌面技能名称',
    validateInput: (s) =>
      /^[\p{L}\p{N} _-]{1,48}$/u.test(s) && s.trim() ? '' : '请输入 1 到 48 个文字、数字、空格或短横线',
  });
  if (!name) return;
  const file = path.join(directory(ctx), name.trim() + '.json');
  if (fs.existsSync(file)) throw Error('已有同名技能，请换一个名字。');
  const ok = await v.window.showWarningMessage(
    '记录所有窗口的鼠标左键点击位置和时间？',
    { modal: true, detail: '按 Esc 保存。最多 120 秒或 80 步。不会采集按键或屏幕画面。' },
    '开始示范',
  );
  if (!ok) return;
  const data = await mouse('record');
  if (!data) return;
  const steps = JSON.parse(data);
  if (!steps.length) return v.window.showInformationMessage('没有记录到点击。');
  fs.writeFileSync(file, JSON.stringify(steps, null, 2), { flag: 'wx' });
  await v.window.showTextDocument(v.Uri.file(file));
}
function read(file) {
  const steps = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (
    !Array.isArray(steps) ||
    !steps.length ||
    steps.length > 80 ||
    steps.some(
      (s) =>
        !s ||
        ![s.x, s.y, s.delay].every(Number.isInteger) ||
        Math.abs(s.x) > 32000 ||
        Math.abs(s.y) > 32000 ||
        s.delay < 0 ||
        s.delay > 10000,
    )
  )
    throw Error('每步都需要整数 x、y 和 0–10000 毫秒的 delay。');
  return steps;
}
async function edit(ctx) {
  const file = await choose(ctx);
  if (!file) return;
  const doc = await v.workspace.openTextDocument(v.Uri.file(file));
  if (doc.isDirty) return v.window.showTextDocument(doc);
  const steps = read(file);
  const item = await v.window.showQuickPick(
    [
      { label: '打开 JSON 源码' },
      ...steps.map((s, index) => ({
        label: index + 1 + ' · 点击 (' + s.x + ', ' + s.y + ') · 等待 ' + s.delay + ' ms',
        index,
      })),
    ],
    { title: '修改技能步骤' },
  );
  if (!item) return;
  if (item.index === undefined) return v.window.showTextDocument(doc);
  const step = steps[item.index];
  const value = await v.window.showInputBox({
    prompt: 'X 坐标, Y 坐标, 等待毫秒数',
    value: [step.x, step.y, step.delay].join(', '),
    validateInput: (s) => (/^-?\d{1,4},\s*-?\d{1,4},\s*(\d{1,4}|10000)$/.test(s) ? null : '检查坐标和延时'),
  });
  if (!value) return;
  const [x, y, delay] = value.split(',').map(Number);
  steps[item.index] = { x, y, delay };
  fs.writeFileSync(file, JSON.stringify(steps, null, 2));
}
async function replay(ctx) {
  const file = await choose(ctx);
  if (!file) return;
  const steps = read(file);
  const ok = await v.window.showWarningMessage(
    '回放 ' + path.basename(file) + ' 的 ' + steps.length + ' 次实际点击？',
    {
      modal: true,
      detail:
        '请先恢复录制时的窗口位置和屏幕缩放。3 秒后开始，按 Esc 停止。\n' +
        steps.map((s) => '(' + s.x + ', ' + s.y + ')').join(' → '),
    },
    '确认回放',
  );
  if (!ok) return;
  steps[0].delay += 3000;
  const result = await mouse('play', steps);
  v.window.showInformationMessage(result === null ? '回放已停止' : '回放完成');
}
module.exports = { record, replay, edit, stop };
