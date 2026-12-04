import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, watch: null, ws: false },
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: 'custom',
})
try {
  const { parseTodoCommand: parse } = await server.ssrLoadModule('/src/lib/todoCommands.ts')
  const stamp = (day, hour = 23, minute = 59) => new Date(2026, 11, day, hour, minute).getTime()
  const now = stamp(5, 14, 0)

  await test('自然语言新增待办，提取标题和截止时间', () => {
    const examples = [
      ['我今天要完成的事情是：发报价单', '发报价单', stamp(5)],
      ['我今天要做的事是发报价单', '发报价单', stamp(5)],
      ['帮我记一下：发报价单', '发报价单', stamp(5)],
      ['把发报价单加到待办', '发报价单', stamp(5)],
      ['我得在明天下午四点之前完成发报价单', '发报价单', stamp(6, 16, 0)],
      ['报价单今天 16:00 前要发出去', '发报价单', stamp(5, 16, 0)],
      ['验收报告最迟 2026-12-10 18:00 要交', '交验收报告', stamp(10, 18, 0)],
      ['下周五下午四点半要验收测试', '验收测试', stamp(11, 16, 30)],
      ['今天要完成的事情是：整理  Pro  Max  报价单', '整理  Pro  Max  报价单', stamp(5)],
      ['验收测试安排在下周五', '验收测试', stamp(11)],
      ['１２月１０日下午四点要发报价单', '发报价单', stamp(10, 16, 0)],
      ['本周五早上九点交验收报告', '交验收报告', stamp(4, 9, 0)],
      ['新增一条待办：测试 111，截止时间为明天的下午四点', '测试 111', stamp(6, 16, 0)],
      ['新增待办「整理明天的计划」', '整理明天的计划', stamp(5)],
      ['新增待办：发报价单、备份材料，写复盘', '发报价单、备份材料，写复盘', stamp(5)],
    ]
    for (const [input, title, dueAt] of examples) assert.deepEqual(parse(input, now), { kind: 'create', title, dueAt }, input)
  })

  await test('疑问、陈述、歧义和无效日期不能触发写入', () => {
    const noCommand = [
      '我今天已经发了报价单', '发报价单可能要等下周', '今天要发报价单吗？', '今天不要发报价单',
      '如果今天要发报价单，先通知我', '删除待办「报价单」？', '删除所有待办', '我明天有空',
      '今天完成了报价单', '我今天要完成的事情是：', '今天要完成',
      '甲' + ' '.repeat(980) + '乙',
    ]
    for (const input of noCommand) assert.equal(parse(input, now), undefined, input)
    for (const input of ['明天25点要发报价单', '新增待办「验收计划」，2026-02-30 截止', '新增待办：发邮件，截止时间为月底']) {
      assert.equal(parse(input, now)?.dueAt, undefined, input)
    }
  })

  await test('查询支持日期、状态、关键词和详情', () => {
    assert.deepEqual(parse('我今天有哪些事要做？', now), {
      kind: 'query', filter: 'open', term: '', dueDay: [stamp(5, 0, 0), stamp(6, 0, 0)],
    })
    assert.deepEqual(parse('查看明天截止的未完成待办「报价」', now), {
      kind: 'query', filter: 'open', term: '报价', dueDay: [stamp(6, 0, 0), stamp(7, 0, 0)],
    })
    assert.deepEqual(parse('搜索「明天的计划」', now), { kind: 'query', filter: 'all', term: '明天的计划' })
    assert.deepEqual(parse('打开待办「发报价单」', now), { kind: 'query', filter: 'all', term: '发报价单', open: true })
    assert.deepEqual(parse('查看回收站', now), { kind: 'query', filter: 'trash', term: '' })
  })

  await test('修改、完成、重新打开、删除及恢复', () => {
    const target = '发报价单'
    const examples = [
      ['把「发报价单」改到明天下午四点', { kind: 'reschedule', dueAt: stamp(6, 16, 0) }],
      ['把「发报价单」提前到明早', { kind: 'reschedule', dueAt: undefined }],
      ['把「发报价单」改名叫「交验收报告」', { kind: 'rename', text: '交验收报告' }],
      ['把「发报价单」的内容改成：发邮件', { kind: 'replace', text: '发邮件' }],
      ['给「发报价单」补一句：抄送客户', { kind: 'append', text: '抄送客户' }],
      ['勾掉待办「发报价单」', { kind: 'complete' }],
      ['把「发报价单」改回未完成', { kind: 'reopen' }],
      ['把「发报价单」移入回收站', { kind: 'trash' }],
      ['把「发报价单」从回收站恢复', { kind: 'restore' }],
    ]
    for (const [input, change] of examples) assert.deepEqual(parse(input, now), { kind: 'change', target, change }, input)
  })
} finally {
  await server.close()
}
