import test from 'node:test'
import assert from 'node:assert/strict'
import { preparedView } from './m6-saved-view-inspector.mjs'

for (const language of ['en', 'ar']) {
  const scope = { deployment: 'test', tenant: 'sample', project: 'demo', resource: 'universities',
    revision: 'v1', account: 'reader', device: 'demo-device', language }
  const current = { ...scope, authorized: true, cloud: false, impersonating: false }
  const grant = { ...scope, kind: 'savedView', allowedFields: ['title'], maxAgeMs: 60000,
    issuedAt: Date.UTC(2026, 11, 21), maxRows: 1, maxBytes: 128 }
  const now = grant.issuedAt + 1
  const title = language === 'ar' ? 'جامعة المثال' : 'Example University'
  function displayedView(grant, fields, rows) {
    const page = rows.map((values, n) => ({ id: String(n), values }))
    return preparedView(grant, fields, page, page.map(row => row.id))
  }
  test(language + ' retains only displayed records and excludes prefetch and duplicate appearances', () => {
    const page = [
      { id: 'one', values: { title } },
      { id: 'two', values: { title: 'unseen' } },
      { id: 'one', values: { title } },
    ]
    hidden(preparedView(grant, ['title'], page).render(current, now))
    const html = preparedView(grant, ['title'], page, ['one', 'one', 'missing']).render(current, now)
    assert.ok(html.includes(title))
    assert.doesNotMatch(html, /unseen/)
    assert.equal(html.match(/<li>/g)?.length, 1)
  })
  const view = () => displayedView(grant, ['title'], [{ title }])
  const hidden = html => assert.doesNotMatch(html, /reader|title|Example|جامعة|secret|<li>/)
  test(language + ' shows the approved local subset and expiry with the correct direction', () => {
    const inspector = view()
    const html = inspector.render(current, now)
    assert.ok(html.includes(title))
    assert.ok(html.includes(language === 'ar' ? 'dir="rtl"' : 'dir="ltr"'))
    assert.ok(html.includes(language === 'ar' ? 'على هذا الجهاز فقط' : 'not a live total'))
    for (const value of ['reader', 'title', '00:01:00.000Z', '<bdi>1</bdi>']) assert.ok(html.includes(value))
    assert.doesNotMatch(html, /<form|<button|<script/)
    inspector.remove()
    hidden(inspector.render(current, now))
  })
  test(language + ' expires at the boundary and cannot reappear after clock rollback', () => {
    const inspector = view()
    const expired = inspector.render(current, grant.issuedAt + grant.maxAgeMs)
    hidden(expired)
    assert.ok(expired.includes(language === 'ar' ? 'انتهت' : 'expired'))
    hidden(inspector.render(current, now))
  })
  test(language + ' clears on scope changes or access loss', () => {
    for (const patch of [...Object.keys(scope).map(key => ({ [key]: 'other' })),
      { authorized: false }, { impersonating: true }, { cloud: true }]) {
      const inspector = view()
      hidden(inspector.render({ ...current, ...patch }, now))
      hidden(inspector.render(current, now))
    }
  })
  test(language + ' rejects unapproved fields, excess rows, UTF-8 overflow and missing grants', () => {
    for (const inspector of [
      displayedView(null, ['title'], [{ title }]),
      displayedView(grant, ['secret'], [{ secret: title }]),
      displayedView(grant, ['title'], [{ title, secret: 'private' }]),
      displayedView(grant, ['title'], [{ title }, { title }]),
      displayedView(grant, ['title'], [{ title: 'ع'.repeat(65) }]),
    ]) hidden(inspector.render(current, now))
  })
  test(language + ' escapes text and isolates the saved fixture from later edits', () => {
    const rows = [{ title: '<script>' }]
    const inspector = displayedView(grant, ['title'], rows)
    rows[0].title = 'changed'
    assert.match(inspector.render(current, now), /&lt;script&gt;/)
  })
}
