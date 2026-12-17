const v = require('vscode');
const { describe } = require('./review');

function install(ctx, tasks) {
  const changes = new v.EventEmitter();
  const state = v.TreeItemCollapsibleState;
  const waiting = (t) => ['待确认', '待审查'].includes(t.status);
  const busy = (t) => t.busy || t.status === '排队中';
  const groups = [
    ['待处理', waiting],
    ['运行中', busy],
    ['历史任务', (t) => !waiting(t) && !busy(t)],
  ];
  const view = v.window.createTreeView('caelum.timeline', {
    showCollapseAll: true,
    treeDataProvider: {
      onDidChangeTreeData: changes.event,
      getTreeItem(item) {
        return item;
      },
      getChildren(parent) {
        if (!parent)
          return groups.flatMap(([title, test], idx) => {
            const items = tasks.filter(test);
            if (!items.length) return [];
            const row = new v.TreeItem(
              title,
              idx === 2 && tasks.length !== items.length ? state.Collapsed : state.Expanded,
            );
            row.description = String(items.length);
            row.id = title;
            row.items = items;
            return [row];
          });
        if (parent.items)
          return parent.items.map((task) => {
            const row = new v.TreeItem(
              task.title.split('\n')[0].slice(0, 90),
              task.changes?.length ? state.Collapsed : state.None,
            );
            row.iconPath = new v.ThemeIcon(
              task.error
                ? 'error'
                : busy(task)
                  ? 'sync~spin'
                  : waiting(task)
                    ? 'git-pull-request'
                    : task.mode === 'Ask'
                      ? 'comment'
                      : 'check',
            );
            row.description = task.status;
            row.tooltip = task.title;
            row.id = task.id;
            row.task = task;
            row.command = { command: 'caelum.resumeTask', title: '继续对话', arguments: [task.id] };
            return row;
          });
        const task = parent.task;
        if (!task) return [];
        return task.changes.map((file, index) => {
          const row = new v.TreeItem(file.name);
          row.iconPath = new v.ThemeIcon('diff');
          const chunks = describe(file).chunks;
          const kept = chunks.filter((c) => !c.skip);
          row.description = kept.length + ' / ' + chunks.length;
          row.command =
            task.status === '待审查' && file.before !== null && chunks.length
              ? {
                  command: 'caelum.inspect',
                  title: '定位审查',
                  arguments: [{ id: task.id, index, chunk: kept[0]?.index || 0 }],
                }
              : { command: 'caelum.taskDiff', title: '对比文件', arguments: [task.id, index] };
          return row;
        });
      },
    },
  });
  ctx.subscriptions.push(changes, view);
  let last;
  return {
    refresh(revision) {
      if (last === revision) return;
      last = revision;
      const count = tasks.filter(waiting).length;
      view.badge = count ? { value: count, tooltip: count + ' 项待处理' } : undefined;
      changes.fire(undefined);
    },
  };
}
module.exports = { install };
