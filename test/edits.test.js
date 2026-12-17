const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const review = require('../extension/review');
const { parseProposal } = require('../extension/engine');
const { replacement } = require('../extension/replacement');
const change = () => ({ name: 'catalog.ts', before: 'a\nb\nc\nd\ne\n', after: 'a\nB\nc\nD\ne\n' });

test('one file, two changes, accept just one and restore choices after restart', () => {
  const file = change();
  assert.deepEqual(
    review.describe(file).chunks.map((c) => c.line),
    [2, 4],
  );
  review.select(file, 1, false);
  const restored = JSON.parse(JSON.stringify(file));
  assert.equal(review.selected(restored), 'a\nB\nc\nd\ne\n');
  assert.equal(review.edits({ changes: [restored] })[0].after, review.selected(restored));
  review.select(restored, 0, false);
  assert.deepEqual(review.edits({ changes: [restored] }), []);
  review.select(restored, undefined, true);
  assert.equal(review.selected(restored), restored.after);
});
test('skip an entire new file without creating it', () => {
  const added = { name: 'new.ts', before: null, after: 'export {};\n' };
  review.select(added, undefined, false);
  assert.deepEqual(review.edits({ changes: [added] }), []);
  review.select(added, 0, true);
  assert.equal(review.selected(added), added.after);
});
test('independently review insertion and deletion, no final newline', () => {
  const file = { name: 'a.txt', before: 'a\nb\nc\nd', after: 'start\na\nc\nd' };
  review.select(file, 0, false);
  assert.equal(review.selected(file), 'a\nc\nd');
  review.select(file, 1, false);
  assert.equal(review.selected(file), file.before);
});
test('inline result with echoed file only replaces the selected line', () => {
  const ctx = {
    before: 'export function nearestStar(stars) {\r\n  ',
    selected: 'return stars.sort(byDistance)[0];',
    after: '\r\n}\r\nexport const version = 1;\r\n',
  };
  const result = 'return [...stars].sort(byDistance)[0];';
  assert.equal(replacement(ctx.before + result + ctx.after, ctx), result);
  assert.equal(replacement(result, ctx), result);
  assert.throws(() => replacement(ctx.before + result, ctx));
  assert.throws(() => replacement(ctx.selected, ctx));
});
test('insert at the cursor or delete the selected text', () => {
  assert.equal(replacement('42', { before: 'const n = ', selected: '', after: ';' }), '42');
  assert.equal(replacement('', { before: '', selected: 'delete', after: '' }), '');
});
test('proposals preserve Windows line endings and reject stale or out-of-project files', (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'caelum-test-'));
  const file = path.join(folder, 'readme.md');
  const before = 'first\r\nsecond\r\nthird\r\n';
  fs.writeFileSync(file, before);
  t.after(() => {
    fs.unlinkSync(file);
    fs.rmdirSync(folder);
  });
  const raw = JSON.stringify({ files: [{ path: 'readme.md', content: 'first\nchanged\nthird\n' }] });
  const [result] = parseProposal(raw, folder, { 'readme.md': before });
  assert.equal(result.after, 'first\r\nchanged\r\nthird\r\n');
  assert.equal(review.describe(result).chunks[0].line, 2);
  assert.throws(() => parseProposal(raw, folder, { 'readme.md': 'stale' }));
  assert.throws(() => parseProposal(raw.replace('readme.md', '../other.md'), folder, {}));
});
