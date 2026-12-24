export const switchKey = 'fb.offline.v1.records.disabled'
export const masterKey = 'fb.offline.v1.public.disabled'
export const enabled = () => localStorage.getItem(masterKey) !== '1' && localStorage.getItem(switchKey) !== '1'
export const changeKey='fb.records.changed.v1'
