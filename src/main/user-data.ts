/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

/**
 * Packaged Novi and `npm start` must share one settings folder, and that
 * folder must live outside the install directory so reinstall keeps prefs.
 *
 * Unpackaged Electron launched as `electron dist/main/main.js` otherwise
 * uses %APPDATA%/Electron. The installed app uses %APPDATA%/Novi.
 */

import { app } from 'electron';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const NOVI_USER_DATA_DIRNAME = 'Novi';
export const LEGACY_UNPACKAGED_DIRNAME = 'Electron';
export const SETTINGS_MIGRATION_MARKER = '.migrated-unpackaged-settings';
export const MIGRATE_USER_FILES = ['settings.json', 'git-ssh-passphrase'] as const;

export interface UserDataIo {
  getAppData(): string;
  setUserData(path: string): void;
  exists(path: string): boolean;
  mkdir(dir: string): void;
  readJson(path: string): Record<string, unknown>;
  writeJson(path: string, data: Record<string, unknown>): void;
  copyFile(from: string, to: string): void;
  writeText(path: string, data: string): void;
}

function defaultIo(): UserDataIo {
  return {
    getAppData: () => app.getPath('appData'),
    setUserData: (path) => app.setPath('userData', path),
    exists: existsSync,
    mkdir: (dir) => mkdirSync(dir, { recursive: true }),
    readJson: (path) => JSON.parse(readFileSync(path, 'utf-8')) as Record<string, unknown>,
    writeJson: (path, data) => writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`, 'utf-8'),
    copyFile: (from, to) => copyFileSync(from, to),
    writeText: (path, data) => writeFileSync(path, data, 'utf-8'),
  };
}

export function noviUserDataPath(appDataDir: string): string {
  return join(appDataDir, NOVI_USER_DATA_DIRNAME);
}

/** Unpackaged `npm start` values win so a reinstall does not keep a stale installed copy. */
export function mergeSettingsJson(
  installed: Record<string, unknown>,
  unpackaged: Record<string, unknown>,
): Record<string, unknown> {
  return { ...installed, ...unpackaged };
}

export function migrateUnpackagedUserData(
  noviDir: string,
  appDataDir: string,
  io: UserDataIo,
): boolean {
  const marker = join(noviDir, SETTINGS_MIGRATION_MARKER);
  if (io.exists(marker)) return false;
  const legacyDir = join(appDataDir, LEGACY_UNPACKAGED_DIRNAME);
  const legacySettings = join(legacyDir, 'settings.json');
  if (!io.exists(legacySettings)) {
    io.writeText(marker, '1\n');
    return false;
  }

  const destSettings = join(noviDir, 'settings.json');
  const installed = io.exists(destSettings) ? io.readJson(destSettings) : {};
  const unpackaged = io.readJson(legacySettings);
  io.writeJson(destSettings, mergeSettingsJson(installed, unpackaged));

  const secretFrom = join(legacyDir, 'git-ssh-passphrase');
  const secretTo = join(noviDir, 'git-ssh-passphrase');
  if (io.exists(secretFrom) && !io.exists(secretTo)) {
    io.copyFile(secretFrom, secretTo);
  }

  io.writeText(marker, '1\n');
  return true;
}

/** Call before any `app.getPath('userData')` / settings read. */
export function pinNoviUserData(io: UserDataIo = defaultIo()): string {
  const dest = noviUserDataPath(io.getAppData());
  io.mkdir(dest);
  io.setUserData(dest);
  migrateUnpackagedUserData(dest, io.getAppData(), io);
  return dest;
}
