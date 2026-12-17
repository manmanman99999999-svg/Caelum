import { CommandsRegistry, ICommandService } from '../../../../platform/commands/common/commands.js';
import { ICodeEditorService } from '../../../../editor/browser/services/codeEditorService.js';
import type { ICodeEditor, IContentWidget } from '../../../../editor/browser/editorBrowser.js';
import type { IDisposable } from '../../../../base/common/lifecycle.js';
import './caelum.css';

const widgets = new WeakMap<ICodeEditor, () => void>();
const hideMenu = new WeakMap<ICodeEditor, () => void>();
const initialized = new WeakSet<ICodeEditorService>();

function makeButton(label: string, hint: string, action: () => void, primary = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = primary ? 'caelum-primary' : '';
  button.title = hint;
  button.setAttribute('aria-label', hint);
  button.textContent = label;
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', action);
  return button;
}

function installSelectionMenu(editor: ICodeEditor, commands: ICommandService) {
  if (hideMenu.has(editor)) return;
  const bar = document.createElement('div');
  bar.className = 'caelum-selection';
  const widget: IContentWidget = {
    getId: () => 'caelum.selection',
    getDomNode: () => bar,
    getPosition: () => {
      const selection = editor.getSelection();
      if (!selection || selection.isEmpty()) return null;
      return { position: selection.getStartPosition(), preference: [1, 2] };
    },
  };
  let shown = false;
  let delay: ReturnType<typeof setTimeout> | undefined;
  function hide() {
    clearTimeout(delay);
    if (shown) editor.removeContentWidget(widget);
    shown = false;
  }
  function update() {
    hide();
    delay = setTimeout(() => {
      if (
        !editor.hasTextFocus() ||
        widgets.has(editor) ||
        editor.getModel()?.uri.scheme !== 'file' ||
        editor.getSelection()?.isEmpty()
      )
        return;
      editor.addContentWidget(widget);
      shown = true;
    }, 240);
  }
  hideMenu.set(editor, hide);
  bar.append(
    makeButton('行内编辑  Ctrl I', '选区内生成修改', () => {
      hide();
      openInline(editor, commands);
    }),
    makeButton('加入对话  Ctrl L', '将选中代码发送到输入框', () => {
      hide();
      void commands.executeCommand('caelum.attachSelection');
    }),
  );
  const listeners = [
    editor.onDidChangeCursorSelection(update),
    editor.onDidBlurEditorText(hide),
    editor.onDidChangeModel(hide),
  ];
  editor.onDidDispose(() => {
    clearTimeout(delay);
    hideMenu.delete(editor);
    for (const item of listeners) item.dispose();
  });
}

function openInline(editor: ICodeEditor, commands: ICommandService) {
  const model = editor.getModel();
  const range = editor.getSelection();
  if (!model || !range || model.uri.scheme !== 'file') return;
  hideMenu.get(editor)?.();
  widgets.get(editor)?.();
  const version = model.getVersionId();
  const selected = model.getValueInRange(range);
  const owner = editor.getDomNode()!.ownerDocument;
  const zone = owner.createElement('div');
  zone.className = 'caelum-edit-zone';
  const panel = owner.createElement('div');
  panel.className = 'caelum-edit';
  const line = owner.createElement('div');
  line.className = 'caelum-edit-line';
  const icon = owner.createElement('span');
  icon.className = 'codicon codicon-edit';
  const input = owner.createElement('input');
  input.type = 'text';
  input.placeholder = selected ? '描述如何修改选中的代码…' : '描述要在光标处插入的代码…';
  input.setAttribute('aria-label', 'Caelum 行内编辑');
  const preview = owner.createElement('pre');
  const footer = owner.createElement('div');
  footer.className = 'caelum-edit-line';
  const message = owner.createElement('span');
  message.textContent = selected ? '仅修改选区' : '在光标处插入';
  const actions = owner.createElement('div');
  const dismiss = () => {
    close();
    editor.focus();
  };
  const closeButton = makeButton('×', '关闭 (Esc)', dismiss);
  line.append(icon, input, closeButton);
  footer.append(message, actions);
  panel.append(line, preview, footer);
  zone.append(panel);
  let zoneId = '';
  let closed = false;
  let request = '';
  let candidate: string | undefined;
  const listeners: IDisposable[] = [];
  const decorations = editor.createDecorationsCollection([
    { range, options: { className: 'caelum-target', description: 'Caelum selected text' } },
  ]);
  const zoneInfo = {
    afterLineNumber: range.startLineNumber - 1,
    heightInPx: 88,
    domNode: zone,
    suppressMouseDown: false,
  };
  editor.changeViewZones((a) => {
    zoneId = a.addZone(zoneInfo);
  });
  widgets.set(editor, close);
  function resize() {
    if (closed) return;
    panel.style.width = Math.max(190, Math.min(720, editor.getLayoutInfo().contentWidth - 20)) + 'px';
    if (!panel.offsetHeight || zoneInfo.heightInPx === panel.offsetHeight + 16) return;
    zoneInfo.heightInPx = panel.offsetHeight + 16;
    editor.changeViewZones((a) => a.layoutZone(zoneId));
  }
  function close() {
    if (closed) return;
    closed = true;
    if (request) void commands.executeCommand('caelum.cancelInline', request);
    for (const d of listeners) d.dispose();
    widgets.delete(editor);
    decorations.clear();
    if (editor.getDomNode()) editor.changeViewZones((a) => a.removeZone(zoneId));
  }
  function accept() {
    if (candidate === undefined || closed || editor.getModel() !== model || model!.getVersionId() !== version)
      return;
    close();
    editor.pushUndoStop();
    editor.executeEdits('caelum.inline', [{ range: range!, text: candidate, forceMoveMarkers: true }]);
    editor.pushUndoStop();
    editor.focus();
  }
  function ask() {
    const question = input.value;
    close();
    void commands.executeCommand('caelum.attachSelection', question);
  }
  function controls() {
    actions.replaceChildren(
      makeButton('转到对话', '带上选区和要求', ask),
      makeButton('生成 ↵', 'Enter', generate, true),
    );
  }
  async function generate() {
    if (!input.value.trim() || request || closed) return;
    candidate = undefined;
    request = crypto.randomUUID();
    preview.replaceChildren();
    input.readOnly = true;
    message.textContent = '正在生成修改…';
    actions.replaceChildren(makeButton('停止', '取消请求', dismiss));
    resize();
    try {
      const result = await commands.executeCommand<{ text?: string; error?: string }>(
        'caelum.generateInline',
        {
          request,
          resource: model!.uri.toString(),
          instruction: input.value,
          start: model!.getOffsetAt(range!.getStartPosition()),
          end: model!.getOffsetAt(range!.getEndPosition()),
          version,
        },
      );
      if (closed) return;
      if (typeof result?.text !== 'string') throw Error(result?.error || '未收到修改建议');
      candidate = result.text;
      if (candidate === selected) throw Error('内容没有变化，请调整要求。');
      for (const [symbol, code, style] of [
        ['−', selected, 'deleted'],
        ['+', candidate, 'added'],
      ]) {
        if (!code) continue;
        const part = owner.createElement('div');
        part.className = style;
        part.textContent = code
          .split(/\r?\n/)
          .map((row) => symbol + '  ' + row)
          .join('\n');
        preview.append(part);
      }
      message.textContent = 'Enter 接受 · Esc 放弃';
      actions.replaceChildren(
        makeButton('重新生成', '重新请求', generate),
        makeButton('放弃', 'Esc', dismiss),
        makeButton('接受 ↵', 'Enter', accept, true),
      );
    } catch (error) {
      if (closed) return;
      candidate = undefined;
      message.textContent = error instanceof Error ? error.message : '无法生成';
      controls();
    } finally {
      request = '';
      if (!closed) {
        input.readOnly = false;
        resize();
        if (panel.contains(owner.activeElement)) input.focus();
      }
    }
  }
  input.addEventListener('input', () => {
    if (candidate === undefined) return;
    candidate = undefined;
    preview.replaceChildren();
    message.textContent = '已调整要求';
    controls();
    resize();
  });
  panel.addEventListener(
    'keydown',
    (event) => {
      event.stopPropagation();
      if (event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        editor.focus();
      }
      if (event.key === 'Enter' && event.target === input) {
        event.preventDefault();
        if (candidate !== undefined) accept();
        else void generate();
      }
    },
    true,
  );
  for (const name of ['mousedown', 'click', 'pointerdown'])
    panel.addEventListener(name, (event) => event.stopPropagation());
  listeners.push(
    editor.onDidChangeModel(close),
    editor.onDidChangeModelContent(close),
    editor.onDidDispose(close),
    editor.onDidLayoutChange(resize),
  );
  controls();
  resize();
  editor.revealLineInCenter(range.startLineNumber, 1);
  if (range.startLineNumber === 1) editor.setScrollTop(0);
  // Monaco makes the DOM node focusable on its first render pass.
  editor.render(true);
  resize();
  input.focus({ preventScroll: true });
  owner.defaultView?.requestAnimationFrame(() => {
    if (closed) return;
    resize();
    if (editor.hasTextFocus()) input.focus({ preventScroll: true });
  });
}

interface ReviewTarget {
  id: string;
  index: number;
  chunk: number;
  total: number;
  resource: string;
  version: number;
  block: {
    line: number;
    old: string;
    text: string;
    removed: number;
    added: number;
    skip: boolean;
    truncated: boolean;
  };
  ordinal: number;
  previous: { index: number; chunk: number };
  next: { index: number; chunk: number };
}

const reviews = new Map<ICodeEditor, { id: string; sync: (excluded: number[][] | null) => void }>();
function openReview(editor: ICodeEditor, commands: ICommandService, data: ReviewTarget) {
  const model = editor.getModel();
  if (!model || model.uri.toString() !== data.resource || model.getVersionId() !== data.version) return;
  const { id, index, chunk, total, block } = data;
  widgets.get(editor)?.();
  hideMenu.get(editor)?.();
  const doc = editor.getDomNode()!.ownerDocument;
  const zone = doc.createElement('div');
  zone.className = 'caelum-edit-zone';
  const panel = doc.createElement('div');
  panel.className = 'caelum-edit caelum-review';
  const anchor = Math.min(block.line, model.getLineCount());
  const end = Math.min(block.line + block.removed - 1, model.getLineCount());
  const marks = editor.createDecorationsCollection();
  const updateLines = (skipped: boolean) => {
    marks.set(
      block.removed && !skipped
        ? [
            {
              range: {
                startLineNumber: anchor,
                startColumn: 1,
                endLineNumber: end,
                endColumn: model.getLineMaxColumn(end),
              },
              options: {
                description: 'Caelum proposed deletion',
                isWholeLine: true,
                className: 'caelum-removed-line',
                linesDecorationsClassName: 'caelum-removed-gutter',
              },
            },
          ]
        : [],
    );
  };
  const footer = doc.createElement('div');
  footer.className = 'caelum-edit-line';
  const count = doc.createElement('span');
  count.className = 'caelum-counter';
  count.textContent = data.ordinal + ' / ' + total;
  const navigation = doc.createElement('div');
  const jump = (step: number) =>
    void commands.executeCommand('caelum.inspect', { id, ...(step === 1 ? data.next : data.previous) });
  const arrow = (label: string, step: number) => {
    const b = makeButton('', label, () => jump(step));
    b.className = 'codicon codicon-chevron-' + (step === 1 ? 'down' : 'up');
    return b;
  };
  navigation.append(count);
  if (total > 1) navigation.append(arrow('上一处改动', -1), arrow('下一处改动', 1));
  const preview = doc.createElement('pre');
  if (block.text) {
    const row = doc.createElement('div');
    row.className = 'added';
    row.textContent = block.text.replace(/\r?\n$/, '') || ' ';
    preview.append(row);
  }
  const status = doc.createElement('span');
  const choices = doc.createElement('div');
  const pick = (keep: boolean) =>
    void commands.executeCommand('caelum.reviewChoice', { id, index, chunk, keep });
  function render(skipped: boolean) {
    updateLines(skipped);
    status.textContent =
      (skipped ? '已排除' : !block.added ? '建议删除 · 待确认' : '已选中 · 待确认') +
      (block.truncated ? ' · 预览已截断' : '');
    preview.style.opacity = skipped ? '0.55' : '1';
    const dismiss = makeButton('', '关闭审查', close);
    dismiss.className = 'codicon codicon-close';
    choices.replaceChildren(
      skipped
        ? makeButton('重新选中', '加入待应用的改动', () => pick(true), true)
        : makeButton('排除此处', '从待应用内容中移除', () => pick(false)),
      dismiss,
    );
  }
  render(block.skip);
  footer.append(navigation, status, choices);
  panel.append(preview, footer);
  zone.append(panel);
  for (const name of ['mousedown', 'pointerdown', 'click'])
    panel.addEventListener(name, (e) => e.stopPropagation());
  const info = { afterLineNumber: end, heightInPx: 60, domNode: zone };
  let zoneId = '',
    closed = false;
  editor.changeViewZones((accessor) => {
    zoneId = accessor.addZone(info);
  });
  const listeners = [
    editor.onDidChangeModel(close),
    editor.onDidChangeModelContent(close),
    editor.onDidDispose(close),
    editor.onDidLayoutChange(resize),
  ];
  function close() {
    if (closed) return;
    closed = true;
    for (const listener of listeners) listener.dispose();
    widgets.delete(editor);
    reviews.delete(editor);
    marks.clear();
    if (editor.getDomNode()) editor.changeViewZones((a) => a.removeZone(zoneId));
  }
  function resize() {
    if (closed) return;
    const layout = editor.getLayoutInfo();
    panel.style.width = Math.max(170, layout.contentWidth - layout.verticalScrollbarWidth) + 'px';
    const source = editor.getDomNode()?.querySelector('.view-lines');
    if (source) {
      const style = doc.defaultView!.getComputedStyle(source);
      preview.style.fontFamily = style.fontFamily;
      preview.style.fontSize = style.fontSize;
      preview.style.lineHeight = style.lineHeight;
      preview.style.tabSize = String(model!.getOptions().tabSize);
    }
    if (!panel.offsetHeight || panel.offsetHeight === info.heightInPx) return;
    info.heightInPx = panel.offsetHeight;
    editor.changeViewZones((accessor) => accessor.layoutZone(zoneId));
  }
  widgets.set(editor, close);
  reviews.set(editor, {
    id,
    sync: (excluded) => {
      if (!excluded) return close();
      render(excluded[index]?.includes(chunk) ?? false);
    },
  });
  const focus = Math.max(1, end);
  const bottom = editor.getTopForLineNumber(focus) - editor.getScrollTop() + info.heightInPx + 45;
  if (bottom > editor.getLayoutInfo().height) editor.revealLineInCenter(focus, 1);
  else editor.revealLineInCenterIfOutsideViewport(focus, 1);
  if (focus === 1) editor.setScrollTop(0);
  editor.render(true);
  resize();
  doc.defaultView?.requestAnimationFrame(resize);
}
CommandsRegistry.registerCommand('caelum.native.review', (accessor, data: ReviewTarget) => {
  const service = accessor.get(ICodeEditorService);
  const editor = service.getActiveCodeEditor() || service.getFocusedCodeEditor();
  if (editor) openReview(editor, accessor.get(ICommandService), data);
});
CommandsRegistry.registerCommand(
  'caelum.native.syncReview',
  (_accessor, id: string, excluded: number[][] | null) => {
    for (const review of reviews.values()) if (review.id === id) review.sync(excluded);
  },
);
CommandsRegistry.registerCommand('caelum.native.initialize', (accessor) => {
  const service = accessor.get(ICodeEditorService);
  const commands = accessor.get(ICommandService);
  if (initialized.has(service)) return;
  initialized.add(service);
  service.listCodeEditors().forEach((e) => installSelectionMenu(e, commands));
  service.onCodeEditorAdd((e) => installSelectionMenu(e, commands));
});
CommandsRegistry.registerCommand('caelum.native.inline', (accessor) => {
  const service = accessor.get(ICodeEditorService);
  const editor = service.getFocusedCodeEditor() || service.getActiveCodeEditor();
  if (editor) openInline(editor, accessor.get(ICommandService));
});
