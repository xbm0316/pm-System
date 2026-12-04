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
  const { parseRecordCommand: parse, commandTime, commandExamples } = await server.ssrLoadModule('/src/lib/recordCommands.ts')
  const todo = { noun: '待办', aliases: ['待办事项'] }
  const stamp = (day, hour = 23, minute = 59) => new Date(2026, 11, day, hour, minute).getTime()
  const now = stamp(5, 14, 0)

  await test('各模块使用同一套增删改查句式', () => {
    for (const noun of ['待办', '需求', '竞品', '任务', '知识库', '会议纪要', '复盘', '资料库', '选品', '投流']) {
      const scope = { noun }
      assert.deepEqual(parse('新增' + noun + '：「测试，第二版」，时间为 大大后天', scope), { kind: 'create', title: '测试，第二版', time: '大大后天' })
      assert.deepEqual(parse('修改' + noun + '：测试，名称 修改为 新测试', scope), { kind: 'edit', target: '测试', edit: { field: '名称', text: '新测试' } })
      assert.deepEqual(parse('删除' + noun + '：测试', scope), { kind: 'delete', target: '测试' })
      assert.deepEqual(parse('查看测试', scope), { kind: 'query', term: '测试' })
      assert.deepEqual(parse('查看' + noun, scope), { kind: 'query', term: '' })
      assert.deepEqual(parse('查看未完成的' + noun, scope), { kind: 'query', term: '', pending: true })
      assert.deepEqual(parse('查看时间为 明天下午四点 的' + noun, scope), { kind: 'query', term: '', time: '明天下午四点' })
      for (const example of commandExamples(noun, '名称', '新名称', true)) assert.ok(parse(example, scope), example)
    }
  })

  await test('旧句式、跨模块写入和缺参数不会解析成操作', () => {
    for (const input of [
      '我今天要完成10个选品', '新增一个今天的待办：测试', '新增待办：测试',
      '新建待办：测试，时间为今天', '删除待办测试', '把测试改到明天', '打开待办',
      '删除待办：所有', '删除需求：测试', '新增需求：测试，时间为今天',
      '修改待办：测试，状态 修改为', '修改待办：，名称 修改为测试', '查看时间为明天的需求',
    ]) assert.equal(parse(input, todo), undefined, input)
    assert.deepEqual(parse('新增待办事项:测试,时间为今天', todo), { kind: 'create', title: '测试', time: '今天' })
  })

  await test('相对日期、星期、具体日期时间和无效时间', () => {
    for (const [text, at] of [
      ['今天', stamp(5)], ['明天', stamp(6)], ['后天', stamp(7)], ['大后天', stamp(8)], ['大大后天', stamp(9)],
      ['周一', stamp(7)], ['周二', stamp(8)], ['周三', stamp(9)], ['周四', stamp(10)], ['周五', stamp(11)],
      ['周六', stamp(5)], ['周日', stamp(6)], ['2026-12-10', stamp(10)],
    ]) assert.deepEqual(commandTime(text, now), { at, dayOnly: true }, text)
    for (const [text, at] of [['明天下午四点半', stamp(6, 16, 30)], ['2026-12-10 18:00', stamp(10, 18, 0)], ['16:00', stamp(5, 16, 0)]]) {
      assert.deepEqual(commandTime(text, now), { at, dayOnly: false }, text)
    }
    for (const text of ['2026-02-30', '明天25点', '月底', '']) assert.throws(() => commandTime(text, now), /时间格式有误/, text)
  })
} finally {
  await server.close()
}
