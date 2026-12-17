const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { taskTrack, reviewStats } = require('../extension/track');
const review = require('../extension/review');
const engine = require('../extension/engine');

test('the three work modes expose only their own stages', () => {
  const keys = (mode) => taskTrack({ mode }).map((n) => n.key);
  assert.deepEqual(keys('Agent'), ['request', 'design', 'test', 'plan', 'diff', 'apply']);
  assert.deepEqual(keys('Plan'), ['request', 'plan', 'diff', 'apply']);
  assert.deepEqual(keys('Ask'), ['request', 'source', 'answer']);
});

test('parallel agents can finish in reverse order and advance only when ready', () => {
  const task = { mode: 'Agent', id: 'a', status: '并行分析', reviews: [] };
  const current = () =>
    taskTrack(task)
      .filter((n) => n.state === 'current')
      .map((n) => n.key);
  assert.deepEqual(current(), ['design', 'test']);
  task.reviews.push({ role: '测试工程师', text: 'test' });
  assert.deepEqual(current(), ['design']);
  task.reviews.push({ role: '架构师', text: 'design' });
  assert.deepEqual(current(), ['plan']);
  task.answer = 'plan';
  task.status = '待确认';
  assert.deepEqual(current(), ['plan']);
  task.status = '待审查';
  assert.deepEqual(current(), ['diff']);
  task.status = '已应用';
  assert.ok(taskTrack(task).every((n) => n.state === 'done'));
});
test('navigate changes across files, keeping new files in the full comparison', () => {
  const files = [
    { before: 'x\ny\nz\n', after: 'u\ny\nv\n' },
    { before: null, after: 'created\n' },
    { before: 'a', after: 'b' },
  ];
  const middle = review.order(files, 0, 1);
  assert.equal(middle.total, 3);
  assert.deepEqual(middle.next, { index: 2, chunk: 0 });
  assert.deepEqual(review.order(files, 0, 0).previous, { index: 2, chunk: 0 });
  assert.deepEqual(review.order(files, 2, 0).next, { index: 0, chunk: 0 });
  assert.equal(review.order(files, 1, 0), undefined);
  review.select(files[0], 0, false);
  assert.deepEqual(reviewStats(files.map(review.describe)), { count: 4, chosen: 3, added: 3, removed: 2 });
});
test('isolated Codex commands have their own home and do not modify the parent environment', () => {
  const env = { CODEX_HOME: 'existing', PATH: 'keep' };
  const opts = engine.cliOptions({ provider: 'codex', isolated: true }, env);
  assert.equal(opts.env.CODEX_HOME, path.join(os.homedir(), '.caelum-ide', 'codex'));
  assert.equal(opts.env.PATH, 'keep');
  assert.equal(env.CODEX_HOME, 'existing');
  assert.deepEqual(engine.cliOptions({ provider: 'codex' }, env), {});
  assert.deepEqual(engine.cliOptions({ provider: 'copilot' }, env), {});
});
