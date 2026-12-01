/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { join } from 'node:path';
import {
  LEGACY_UNPACKAGED_DIRNAME,
  mergeSettingsJson,
  migrateUnpackagedUserData,
  noviUserDataPath,
  pinNoviUserData,
  SETTINGS_MIGRATION_MARKER,
  type UserDataIo,
} from '../../main/user-data';

describe('noviUserDataPath', () => {
  it('is AppData/Novi, not the install directory and not Electron', () => {
    expect(noviUserDataPath('C:\\Users\\aeonath\\AppData\\Roaming')).toBe(
      join('C:\\Users\\aeonath\\AppData\\Roaming', 'Novi'),
    );
    expect(noviUserDataPath('/home/aeonath/.config')).toBe(join('/home/aeonath/.config', 'Novi'));
  });
});

describe('mergeSettingsJson', () => {
  it('lets unpackaged npm-start settings win over a stale installed copy', () => {
    expect(mergeSettingsJson(
      { gitenabled: false, vimode: true },
      { gitenabled: true, gitSshKey: '/home/a/.ssh/id' },
    )).toEqual({
      gitenabled: true,
      vimode: true,
      gitSshKey: '/home/a/.ssh/id',
    });
  });
});

describe('migrateUnpackagedUserData', () => {
  function fakeIo(files: Record<string, string>): UserDataIo & { files: Record<string, string> } {
    const store = { ...files };
    return {
      files: store,
      getAppData: () => '/appdata',
      setUserData: () => {},
      exists: (path) => Object.prototype.hasOwnProperty.call(store, path),
      mkdir: () => {},
      readJson: (path) => JSON.parse(store[path]) as Record<string, unknown>,
      writeJson: (path, data) => {
        store[path] = JSON.stringify(data);
      },
      copyFile: (from, to) => {
        store[to] = store[from];
      },
      writeText: (path, data) => {
        store[path] = data;
      },
    };
  }

  it('merges Electron settings.json into Novi once', () => {
    const noviDir = join('/appdata', 'Novi');
    const electronDir = join('/appdata', LEGACY_UNPACKAGED_DIRNAME);
    const io = fakeIo({
      [join(noviDir, 'settings.json')]: JSON.stringify({ gitenabled: false, vimode: true }),
      [join(electronDir, 'settings.json')]: JSON.stringify({ gitenabled: true, gitSshKey: 'id' }),
    });
    expect(migrateUnpackagedUserData(noviDir, '/appdata', io)).toBe(true);
    expect(JSON.parse(io.files[join(noviDir, 'settings.json')])).toEqual({
      gitenabled: true,
      vimode: true,
      gitSshKey: 'id',
    });
    expect(io.files[join(noviDir, SETTINGS_MIGRATION_MARKER)]).toBeDefined();
    expect(migrateUnpackagedUserData(noviDir, '/appdata', io)).toBe(false);
  });

  it('copies the remembered SSH passphrase when Novi does not have one yet', () => {
    const noviDir = join('/appdata', 'Novi');
    const electronDir = join('/appdata', LEGACY_UNPACKAGED_DIRNAME);
    const io = fakeIo({
      [join(electronDir, 'settings.json')]: '{}',
      [join(electronDir, 'git-ssh-passphrase')]: 'secret',
    });
    migrateUnpackagedUserData(noviDir, '/appdata', io);
    expect(io.files[join(noviDir, 'git-ssh-passphrase')]).toBe('secret');
  });
});

describe('pinNoviUserData', () => {
  it('points Electron userData at AppData/Novi before settings are read', () => {
    const setUserData = jest.fn();
    const io: UserDataIo = {
      getAppData: () => '/appdata',
      setUserData,
      exists: () => false,
      mkdir: jest.fn(),
      readJson: () => ({}),
      writeJson: () => {},
      copyFile: () => {},
      writeText: () => {},
    };
    expect(pinNoviUserData(io)).toBe(join('/appdata', 'Novi'));
    expect(setUserData).toHaveBeenCalledWith(join('/appdata', 'Novi'));
  });
});
