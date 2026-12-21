// P15 evidence only. Simulate a single prepared, read-only snapshot in memory.
// A trusted server supplies the grant and scoped, filtered rows together.
import { inspectResource } from './m6-resource-policy.mjs'

const copy = {
  en: {
    online: 'Online only', expired: 'Saved copy expired', rejected: 'Access denied',
    title: 'Saved view · Read only', count: 'Rows on this device, not a live total',
    fields: 'Saved fields', owner: 'Owner', saved: 'Saved at', expires: 'Expires at',
    remove: 'Remove this copy from the device',
  },
  ar: {
    online: 'متاح عبر الإنترنت فقط', expired: 'انتهت صلاحية النسخة', rejected: 'الوصول مرفوض',
    title: 'عرض محفوظ · للقراءة فقط', count: 'عدد الصفوف على هذا الجهاز فقط',
    fields: 'الحقول المحفوظة', owner: 'المالك', saved: 'تاريخ الحفظ', expires: 'انتهاء الصلاحية',
    remove: 'إزالة النسخة من هذا الجهاز',
  },
}

const escapeText = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const positive = n => Number.isSafeInteger(n) && n > 0

// A renderer reports the IDs shown to the visitor. Fetching or prefetching a page
// alone must not populate the offline copy. These IDs are never an access grant.
export function preparedView(grant, fields, page, displayedIds = []) {
  const displayed = new Set(displayedIds)
  const seen = new Map()
  for (const { id, values } of page) {
    if (typeof id === 'string' && id && displayed.has(id)) seen.set(id, values)
  }
  const rows = [...seen.values()]
  // No live connector or local database. Keep only a private copy of the fixture.
  let snapshot = structuredClone({ grant, mode: 'snapshot', fields, rows })
  const remove = () => { snapshot = null }
  function render(current, now) {
    const language = current?.language === 'ar' ? 'ar' : 'en'
    const labels = copy[language]
    const section = html => `<section lang="${language}" dir="${language === 'ar' ? 'rtl' : 'ltr'}">${html}</section>`
    const unavailable = status => {
      remove()
      return section(`<p role="status">${labels[status]}</p>`)
    }
    const grant = snapshot?.grant
    if (!grant || !current || !snapshot.rows.length) return unavailable('online')
    if (grant.kind !== 'savedView' || !Object.hasOwn(copy, current.language)) return unavailable('rejected')
    const policy = inspectResource(grant, current, { ...grant, mode: snapshot.mode, fields: snapshot.fields }, now)
    if (!policy.readable || policy.mode !== 'snapshot') return unavailable(policy.status || 'online')
    const { fields, rows } = snapshot
    if (!Number.isFinite(new Date(policy.expiresAt).getTime()) || grant.issuedAt < 0 ||
        !positive(grant.maxRows) || !positive(grant.maxBytes) || !Array.isArray(rows) ||
        rows.length > grant.maxRows || new Set(fields).size !== fields.length ||
        rows.some(row => !row || typeof row !== 'object' || Array.isArray(row) ||
          Object.keys(row).length !== fields.length ||
          fields.some(key => !Object.hasOwn(row, key) || typeof row[key] !== 'string')) ||
        new TextEncoder().encode(JSON.stringify(rows)).length > grant.maxBytes) return unavailable('rejected')

    const detail = (key, value) => `<dt>${labels[key]}</dt><dd><bdi>${escapeText(value)}</bdi></dd>`
    const details = [
      detail('owner', policy.owner), detail('fields', fields.join(', ')),
      detail('saved', new Date(grant.issuedAt).toISOString()),
      detail('expires', new Date(policy.expiresAt).toISOString()), detail('count', rows.length),
    ]
    const list = rows.map(row => `<li>${fields.map(key => `<bdi>${escapeText(row[key])}</bdi>`).join(' · ')}</li>`)
    return section(`<h2>${labels.title}</h2><dl>${details.join('')}</dl><ul>${list.join('')}</ul><p>${labels.remove}</p>`)
  }
  return { render, remove }
}
