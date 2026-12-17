const { diffLines } = require('node:fs').existsSync(require('node:path').join(__dirname, 'lib/diff.js'))
  ? require('./lib/diff')
  : require('diff');

// Store decisions separately so a partial review can be resumed after a reload.
const cache = new WeakMap();
function blocks(change) {
  const key = cache.get(change);
  if (key && key.before === change.before && key.after === change.after) return key.parts;
  const diff = diffLines(change.before ?? '', change.after, { maxEditLength: 3500, timeout: 100 });
  let parts = [],
    line = 1,
    index = 0;
  if (change.before === null || !diff) {
    parts = [
      {
        old: change.before ?? '',
        text: change.after,
        line,
        index,
        removed: count(change.before),
        added: count(change.after),
      },
    ];
  } else {
    for (const span of diff) {
      if (!span.added && !span.removed) {
        parts.push({ same: span.value });
        line += span.count;
        continue;
      }
      if (!parts.length || parts.at(-1).same !== undefined)
        parts.push({ old: '', text: '', added: 0, removed: 0, line, index: index++ });
      const h = parts.at(-1);
      if (span.added) {
        h.text += span.value;
        h.added += span.count;
      } else {
        h.old += span.value;
        h.removed += span.count;
        line += span.count;
      }
    }
  }
  cache.set(change, { before: change.before, after: change.after, parts });
  return parts;
}
function count(text) {
  if (!text) return 0;
  return text.split('\n').length - Number(text.endsWith('\n'));
}
function describe(change) {
  const chunks = blocks(change)
    .filter((h) => h.index !== undefined)
    .map((h) => ({
      index: h.index,
      line: h.line,
      added: h.added,
      removed: h.removed,
      skip: Boolean(change.skipped?.includes(h.index)),
      old: h.old.slice(0, 1200),
      text: h.text.slice(0, 1200),
      truncated: h.old.length > 1200 || h.text.length > 1200,
    }));
  return { name: change.name, created: change.before === null, chunks };
}
function select(change, index, keep) {
  const skipped = new Set(change.skipped || []);
  for (const part of blocks(change)) {
    if (part.index === undefined || (index !== undefined && part.index !== index)) continue;
    if (keep) skipped.delete(part.index);
    else skipped.add(part.index);
  }
  change.skipped = Array.from(skipped);
}
function selected(change) {
  if (!change.skipped?.length) return change.after;
  if (change.before === null) return null;
  return blocks(change)
    .map((part) => part.same ?? (change.skipped.includes(part.index) ? part.old : part.text))
    .join('');
}
function edits(task) {
  return task.changes
    .map((item) => ({ name: item.name, before: item.before, after: selected(item) }))
    .filter((item) => item.before !== item.after);
}
function order(changes, index, chunk) {
  const all = changes.flatMap((file, i) =>
    file.before === null
      ? []
      : blocks(file)
          .filter((h) => h.index !== undefined)
          .map((h) => ({ index: i, chunk: h.index })),
  );
  const at = all.findIndex((c) => c.index === index && c.chunk === chunk);
  if (at < 0) return;
  return { ordinal: at + 1, total: all.length, previous: all.at(at - 1), next: all[(at + 1) % all.length] };
}
module.exports = { describe, select, selected, edits, order };
