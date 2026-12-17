'use strict';
// Shared by the start page, task history and narrow conversation view.
function taskTrack(task) {
  const ask = task.mode === 'Ask',
    parallel = task.mode === 'Agent';
  const phases = [
    ['request', '需求', '写下目标，可附加项目文件或代码选区。'],
    ...(parallel
      ? [
          ['design', '架构分析', '架构师会检查依赖、改动范围和兼容性。'],
          ['test', '测试分析', '测试工程师会找出潜在风险和验证方法。'],
        ]
      : []),
    ...(ask
      ? [
          ['source', '检索', '在已授权的项目中匹配相关文件。'],
          ['answer', '回答', '基于上下文回答问题，保留参考文件。'],
        ]
      : [
          ['plan', '方案', '先确认实施计划，再让模型生成文件改动。'],
          ['diff', '审查', '按文件和行检查差异，排除不需要的修改。'],
          ['apply', '应用', '确认后写入选中的改动，保留撤销记录。'],
        ]),
  ];
  const stage = ask
    ? task.answer
      ? 'answer'
      : task.sources
        ? 'answer'
        : 'source'
    : task.status === '已应用' || task.status === '已撤销'
      ? 'apply'
      : task.answer && task.status !== '待确认'
        ? 'diff'
        : parallel && !task.answer && !(task.reviews?.length >= 2)
          ? 'design'
          : 'plan';
  const current = phases.findIndex((p) => p[0] === stage);
  return phases.map(([key, title, help], index) => {
    const role = key === 'design' ? '架构师' : key === 'test' ? '测试工程师' : undefined;
    const review = role ? task.reviews?.find((r) => r.role === role) : undefined;
    let state = 'later';
    if (!task.id) state = 'sample';
    else if (['准备中', '排队中'].includes(task.status)) state = index === 0 ? 'current' : 'later';
    else if (role && stage === 'design') state = review ? 'done' : 'current';
    else if (index < current) state = 'done';
    else if (index === current)
      state = ['已回答', '已应用', '已撤销', '无变化'].includes(task.status) ? 'done' : 'current';
    if (state === 'current' && ['已取消', '失败', '已中断', '已放弃'].includes(task.status))
      state = 'stopped';
    return { key, title, help, state, review: review?.text };
  });
}
function reviewStats(files = []) {
  const all = files.flatMap((f) => f.chunks);
  const kept = all.filter((c) => !c.skip);
  return {
    count: all.length,
    chosen: kept.length,
    added: kept.reduce((a, c) => a + c.added, 0),
    removed: kept.reduce((a, c) => a + c.removed, 0),
  };
}
if (typeof module !== 'undefined') module.exports = { taskTrack, reviewStats };
