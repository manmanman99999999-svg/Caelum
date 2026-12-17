// Return just the requested replacement even when the model echoes the source.
function replacement(raw, { before, after, selected }) {
  const normalized = (s) => s.replace(/\r\n/g, '\n');
  if (typeof raw !== 'string') throw Error('未生成有效代码。');
  let text = normalized(raw);
  const head = normalized(before);
  const tail = normalized(after);
  const matchHead = head.trim().length >= 16 && text.startsWith(head);
  const matchTail = tail.trim().length >= 16 && text.endsWith(tail);
  if (matchHead || matchTail) {
    if (!text.startsWith(head) || !text.endsWith(tail) || text.length < head.length + tail.length)
      throw Error('模型重复了部分上下文，请重新生成。');
    text = text.slice(head.length, text.length - tail.length);
  }
  if (
    (head.trim().length >= 45 && text.includes(head.trim().slice(-45))) ||
    (tail.trim().length >= 45 && text.includes(tail.trim().slice(0, 45))) ||
    text.length > Math.max(8000, selected.length * 4)
  ) {
    throw Error('返回内容超出了选区，请缩小修改范围。');
  }
  if (normalized(selected) === text) throw Error('内容没有变化，请调整要求。');
  return text;
}
module.exports = { replacement };
