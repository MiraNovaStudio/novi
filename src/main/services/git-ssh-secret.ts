/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

/**
 * SSH key passphrase for Git push/pull.
 * Session memory avoids asking twice in one push (push then fetch).
 * With Remember enabled, Electron safeStorage encrypts the secret to a
 * file under userData so only this OS account can decrypt it.
 */

import { app, safeStorage } from 'electron';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { getSetting, setSetting } from '../settings.js';

export const GIT_REMEMBER_SSH_PASSWORD = 'gitRememberSshPassword';
const SECRET_FILE = 'git-ssh-passphrase';

export interface GitSshPasswordStatus {
  stored: boolean;
  remember: boolean;
  encryptionAvailable: boolean;
  /** File is present but OS decryption failed — Settings should ask to save again. */
  unreadable: boolean;
}

export interface SecretCrypto {
  isAvailable(): boolean;
  encrypt(plain: string): Buffer;
  decrypt(data: Buffer): string;
}

export interface SecretIo {
  userDataPath(): string;
  exists(path: string): boolean;
  read(path: string): Buffer;
  write(path: string, data: Buffer): void;
  remove(path: string): void;
}

export interface RememberStore {
  get(): boolean;
  set(value: boolean): void;
}

function electronCrypto(): SecretCrypto {
  return {
    isAvailable: () => {
      try {
        return safeStorage.isEncryptionAvailable();
      } catch {
        return false;
      }
    },
    encrypt: (plain) => safeStorage.encryptString(plain),
    decrypt: (data) => safeStorage.decryptString(data),
  };
}

function electronIo(): SecretIo {
  return {
    userDataPath: () => app.getPath('userData'),
    exists: (path) => existsSync(path),
    read: (path) => readFileSync(path),
    write: (path, data) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, data, { mode: 0o600 });
    },
    remove: (path) => unlinkSync(path),
  };
}

function settingsRemember(): RememberStore {
  return {
    get: () => getSetting<boolean>(GIT_REMEMBER_SSH_PASSWORD, false) === true,
    set: (value) => setSetting(GIT_REMEMBER_SSH_PASSWORD, value),
  };
}

let cryptoImpl: SecretCrypto | null = null;
let ioImpl: SecretIo | null = null;
let rememberImpl: RememberStore | null = null;
let memory: string | null = null;
let memoryRejected = false;

function crypto(): SecretCrypto {
  return cryptoImpl ?? (cryptoImpl = electronCrypto());
}

function io(): SecretIo {
  return ioImpl ?? (ioImpl = electronIo());
}

function rememberStore(): RememberStore {
  return rememberImpl ?? (rememberImpl = settingsRemember());
}

function secretPath(): string {
  return join(io().userDataPath(), SECRET_FILE);
}

function removeStoredFile(): void {
  const path = secretPath();
  if (!io().exists(path)) return;
  try {
    io().remove(path);
  } catch {
    // Ignore missing or locked files
  }
}

function persist(plain: string): { success: boolean; error?: string } {
  if (!crypto().isAvailable()) {
    return { success: false, error: 'OS encryption is not available, so Novi cannot store the password.' };
  }
  try {
    io().write(secretPath(), crypto().encrypt(plain));
    return { success: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { success: false, error: message || 'Could not store the password.' };
  }
}

export function configureGitSshSecret(opts: {
  crypto?: SecretCrypto;
  io?: SecretIo;
  remember?: RememberStore;
}): void {
  if (opts.crypto) cryptoImpl = opts.crypto;
  if (opts.io) ioImpl = opts.io;
  if (opts.remember) rememberImpl = opts.remember;
}

export function resetGitSshSecretForTests(): void {
  memory = null;
  memoryRejected = false;
  cryptoImpl = null;
  ioImpl = null;
  rememberImpl = null;
}

export function clearGitSshPasswordMemoryForTests(): void {
  memory = null;
}

export function isGitSshPasswordEncryptionAvailable(): boolean {
  return crypto().isAvailable();
}

export function isGitSshPasswordRememberEnabled(): boolean {
  return rememberStore().get();
}

export function hasStoredGitSshPassword(): boolean {
  return io().exists(secretPath());
}

function decryptStoredFile(): string | null {
  if (!crypto().isAvailable()) return null;
  const path = secretPath();
  if (!io().exists(path)) return null;
  try {
    const plain = crypto().decrypt(io().read(path));
    return plain || null;
  } catch {
    return null;
  }
}

export function gitSshPasswordStatus(): GitSshPasswordStatus {
  const fileExists = hasStoredGitSshPassword();
  const readable = !!memory || decryptStoredFile() !== null;
  return {
    stored: readable,
    remember: isGitSshPasswordRememberEnabled(),
    encryptionAvailable: isGitSshPasswordEncryptionAvailable(),
    unreadable: fileExists && !readable,
  };
}

export function getGitSshPassword(): string | null {
  if (memoryRejected) return null;
  if (memory) return memory;
  const plain = decryptStoredFile();
  if (!plain) return null;
  memory = plain;
  return plain;
}

export function saveGitSshPassword(plain: string): { success: boolean; error?: string } {
  if (!plain) return { success: false, error: 'Enter a password to save.' };
  memoryRejected = false;
  rememberStore().set(true);
  const result = persist(plain);
  if (result.success) memory = plain;
  return result;
}

export function cacheGitSshPassword(plain: string): void {
  if (!plain) return;
  memoryRejected = false;
  memory = plain;
  if (isGitSshPasswordRememberEnabled()) persist(plain);
}

/** Stop auto-filling the session password after SSH rejected it. */
export function rejectGitSshPassword(): void {
  memoryRejected = true;
}

export function setGitSshPasswordRemember(enabled: boolean): GitSshPasswordStatus {
  rememberStore().set(enabled);
  if (enabled) {
    if (memory) persist(memory);
  } else {
    removeStoredFile();
  }
  return gitSshPasswordStatus();
}

export function forgetGitSshPassword(): GitSshPasswordStatus {
  memory = null;
  memoryRejected = false;
  removeStoredFile();
  return gitSshPasswordStatus();
}

/**
 * Feed a stored passphrase once per git process. A second OpenSSH prompt
 * in the same process means the stored value was wrong, so ask the user.
 * A new requester (push, then fetch) reuses session memory so the user
 * is not asked twice for one Git panel push.
 */
/** Cached passphrase only — never open the Git panel prompt. Used for background fetch. */
export function createSilentPassphraseRequester(): (prompt: string) => Promise<string | null> {
  return createPassphraseRequester(async () => null);
}

export function createPassphraseRequester(
  askUser: (prompt: string) => Promise<string | null>,
): (prompt: string) => Promise<string | null> {
  return async (prompt: string) => {
    const stored = getGitSshPassword();
    if (stored) return stored;
    const entered = await askUser(prompt);
    if (entered) cacheGitSshPassword(entered);
    return entered;
  };
}
