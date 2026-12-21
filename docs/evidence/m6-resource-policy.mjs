// P15 reference model for the Builder inspector. This does not grant access,
// persist data, open a device store or dispatch an online action.
const choices = {
  savedView: ['online', 'snapshot'],
  note: ['online', 'sync', 'device'],
  builderDraft: ['online', 'sync'],
  preference: ['device'],
}
const scopeKeys = ['deployment','tenant','project','account','device','resource','language','revision']
const online = Object.freeze({ modes: Object.freeze(['online']), mode: 'online', fields: [], readable: false, replay: false })
const deny = status => ({...online, status, clearLocal: true})

export function inspectResource(grant, current, draft, now) {
  if (!grant || !current || !draft) return online
  // The inputs represent a trusted, prepared grant and the current scope.
  if (current.authorized !== true || current.impersonating !== false ||
      current.cloud !== false || !Object.hasOwn(choices, grant.kind) ||
      scopeKeys.some(k => typeof grant[k] !== 'string' || !grant[k].trim() ||
        grant[k] !== current[k] || grant[k] !== draft[k])) return deny('rejected')
  const modes = [...choices[grant.kind]]
  if (!modes.includes(draft.mode)) return deny('rejected')
  if (draft.mode === 'online') return {...online, modes, clearLocal: true}
  if (!Array.isArray(grant.allowedFields) || !Array.isArray(draft.fields) || !draft.fields.length ||
      draft.fields.some(f => typeof f !== 'string' || !f || !grant.allowedFields.includes(f))) return deny('rejected')
  if (!Number.isSafeInteger(grant.maxAgeMs) || grant.maxAgeMs <= 0 ||
      !Number.isSafeInteger(grant.issuedAt + grant.maxAgeMs) || !Number.isSafeInteger(grant.issuedAt) || !Number.isSafeInteger(now) ||
      now < grant.issuedAt || now - grant.issuedAt >= grant.maxAgeMs) return deny('expired')
  const sync = draft.mode === 'sync'
  const status = !sync ? 'local' : draft.rejected ? 'rejected' : draft.conflict ? 'conflicted' :
    draft.receipt && draft.receipt.operation === draft.operation && typeof draft.operation === 'string' &&
    draft.operation.length > 0 && draft.receipt.accepted === true &&
    scopeKeys.every(k => draft.receipt[k] === grant[k]) ? 'synced' : 'pending'
  if (status === 'rejected') return deny(status)
  return {modes, mode: draft.mode, status, fields: [...draft.fields], owner: grant.account,
    expiresAt: grant.issuedAt + grant.maxAgeMs, readable: true, replay: false,
    deletion: sync ? 'review-deletion-online' : 'remove-device-copy'}
}
