import { assert, test } from 'orca/testing'
import { activeProfileId, userDataDirs } from './acks'

test('Orca\'s user-data folder is the one it was told to use, then the platform default', () => {
  assert.deepEqual(userDataDirs('darwin', {}, '/Users/u'), ['/Users/u/Library/Application Support/orca'])
  assert.deepEqual(userDataDirs('darwin', { ORCA_USER_DATA_PATH: '/data/orca' }, '/Users/u'), ['/data/orca', '/Users/u/Library/Application Support/orca'])
  assert.deepEqual(userDataDirs('linux', {}, '/home/u'), ['/home/u/.config/orca'])
  assert.deepEqual(userDataDirs('linux', { XDG_CONFIG_HOME: '/cfg' }, '/home/u'), ['/cfg/orca'])
  assert.deepEqual(userDataDirs('win32', { APPDATA: 'C:/Users/u/AppData/Roaming' }, 'C:/Users/u'), ['C:/Users/u/AppData/Roaming/orca'])
})

test('the active profile comes from the profile index, and a bad index names none', () => {
  assert.equal(activeProfileId('{"schemaVersion":1,"activeProfileId":"work-2","profiles":[]}'), 'work-2')
  for (const bad of ['', 'nope', '[]', '{}', '{"activeProfileId":7}', '{"activeProfileId":"../escape"}', '{"activeProfileId":""}']) {
    assert.equal(activeProfileId(bad), null)
  }
})
