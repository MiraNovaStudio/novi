/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { join } from 'path';
import {
  cacheGitSshPassword,
  clearGitSshPasswordMemoryForTests,
  configureGitSshSecret,
  createPassphraseRequester,
  createSilentPassphraseRequester,
  forgetGitSshPassword,
  getGitSshPassword,
  gitSshPasswordStatus,
  rejectGitSshPassword,
  resetGitSshSecretForTests,
  saveGitSshPassword,
  setGitSshPasswordRemember,
  type SecretCrypto,
  type SecretIo,
} from '../../main/services/git-ssh-secret';

function memoryCrypto(available = true): SecretCrypto {
  return {
    isAvailable: () => available,
    encrypt: (plain) => Buffer.from(`enc:${plain}`, 'utf8'),
    decrypt: (data) => {
      const text = data.toString('utf8');
      if (!text.startsWith('enc:')) throw new Error('bad payload');
      return text.slice(4);
    },
  };
}

function memoryIo(): SecretIo & { files: Map<string, Buffer> } {
  const files = new Map<string, Buffer>();
  return {
    files,
    userDataPath: () => '/userdata',
    exists: (path) => files.has(path),
    read: (path) => {
      const data = files.get(path);
      if (!data) throw new Error('missing');
      return data;
    },
    write: (path, data) => { files.set(path, data); },
    remove: (path) => { files.delete(path); },
  };
}

function rememberFlag(initial = false) {
  let value = initial;
  return {
    get: () => value,
    set: (next: boolean) => { value = next; },
  };
}

beforeEach(() => {
  resetGitSshSecretForTests();
});

afterEach(() => {
  resetGitSshSecretForTests();
});

describe('git SSH password store', () => {
  it('saves an encrypted password, reports it stored, and loads it after a restart', () => {
    const io = memoryIo();
    configureGitSshSecret({ crypto: memoryCrypto(), io, remember: rememberFlag() });

    expect(saveGitSshPassword('s3cret')).toEqual({ success: true });
    expect(gitSshPasswordStatus()).toEqual({ stored: true, remember: true, encryptionAvailable: true, unreadable: false });
    expect(io.files.get(join('/userdata', 'git-ssh-passphrase'))?.toString()).toBe('enc:s3cret');

    clearGitSshPasswordMemoryForTests();
    expect(getGitSshPassword()).toBe('s3cret');
  });

  it('overwrites a stored password', () => {
    configureGitSshSecret({ crypto: memoryCrypto(), io: memoryIo(), remember: rememberFlag() });
    saveGitSshPassword('old');
    saveGitSshPassword('new');
    clearGitSshPasswordMemoryForTests();
    expect(getGitSshPassword()).toBe('new');
  });

  it('Forget Password clears memory and the encrypted file', () => {
    const io = memoryIo();
    configureGitSshSecret({ crypto: memoryCrypto(), io, remember: rememberFlag() });
    saveGitSshPassword('s3cret');
    expect(forgetGitSshPassword()).toEqual({ stored: false, remember: true, encryptionAvailable: true, unreadable: false });
    expect(getGitSshPassword()).toBeNull();
    expect(io.files.size).toBe(0);
  });

  it('turning Remember off deletes the file but keeps the session password', () => {
    const io = memoryIo();
    configureGitSshSecret({ crypto: memoryCrypto(), io, remember: rememberFlag() });
    saveGitSshPassword('s3cret');
    setGitSshPasswordRemember(false);
    expect(io.files.size).toBe(0);
    expect(getGitSshPassword()).toBe('s3cret');
    clearGitSshPasswordMemoryForTests();
    expect(getGitSshPassword()).toBeNull();
  });

  it('does not persist a Git-panel entry unless Remember is on', () => {
    const io = memoryIo();
    configureGitSshSecret({ crypto: memoryCrypto(), io, remember: rememberFlag(false) });
    cacheGitSshPassword('typed');
    expect(getGitSshPassword()).toBe('typed');
    expect(io.files.size).toBe(0);
  });

  it('refuses to save when OS encryption is not available', () => {
    configureGitSshSecret({ crypto: memoryCrypto(false), io: memoryIo(), remember: rememberFlag() });
    const result = saveGitSshPassword('s3cret');
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/encryption/i);
    expect(gitSshPasswordStatus()).toEqual({ stored: false, remember: true, encryptionAvailable: false, unreadable: false });
  });

  it('does not save an empty password', () => {
    configureGitSshSecret({ crypto: memoryCrypto(), io: memoryIo(), remember: rememberFlag() });
    expect(saveGitSshPassword('')).toEqual({ success: false, error: 'Enter a password to save.' });
  });

  it('does not report Password saved when the file cannot be decrypted', () => {
    const io = memoryIo();
    configureGitSshSecret({ crypto: memoryCrypto(), io, remember: rememberFlag(true) });
    io.files.set(join('/userdata', 'git-ssh-passphrase'), Buffer.from('not-encrypted'));
    expect(gitSshPasswordStatus()).toEqual({ stored: false, remember: true, encryptionAvailable: true, unreadable: true });
    expect(getGitSshPassword()).toBeNull();
  });

  it('loads the encrypted file even after a restart with Remember already on', () => {
    const io = memoryIo();
    configureGitSshSecret({ crypto: memoryCrypto(), io, remember: rememberFlag(true) });
    io.files.set(join('/userdata', 'git-ssh-passphrase'), Buffer.from('enc:s3cret'));
    expect(getGitSshPassword()).toBe('s3cret');
    expect(gitSshPasswordStatus().stored).toBe(true);
  });
});

describe('createPassphraseRequester', () => {
  it('keeps using the saved password and never asks the Git panel for it', async () => {
    configureGitSshSecret({ crypto: memoryCrypto(), io: memoryIo(), remember: rememberFlag() });
    saveGitSshPassword('stored');
    const askUser = jest.fn(async () => 'typed');
    const request = createPassphraseRequester(askUser);

    await expect(request('first')).resolves.toBe('stored');
    await expect(request('again')).resolves.toBe('stored');
    expect(askUser).not.toHaveBeenCalled();
  });

  it('stops auto-filling after SSH rejects the session password', async () => {
    configureGitSshSecret({ crypto: memoryCrypto(), io: memoryIo(), remember: rememberFlag(false) });
    cacheGitSshPassword('wrong');
    rejectGitSshPassword();
    const askUser = jest.fn(async () => 'correct');
    await expect(createPassphraseRequester(askUser)('push')).resolves.toBe('correct');
    expect(askUser).toHaveBeenCalledTimes(1);
  });

  it('reuses a typed password for the next git process so push then fetch ask once', async () => {
    configureGitSshSecret({ crypto: memoryCrypto(), io: memoryIo(), remember: rememberFlag(false) });
    const askUser = jest.fn(async () => 'typed');

    await expect(createPassphraseRequester(askUser)('push')).resolves.toBe('typed');
    await expect(createPassphraseRequester(askUser)('fetch')).resolves.toBe('typed');
    expect(askUser).toHaveBeenCalledTimes(1);
  });

  it('never asks the user on a silent fetch', async () => {
    configureGitSshSecret({ crypto: memoryCrypto(), io: memoryIo(), remember: rememberFlag(false) });
    await expect(createSilentPassphraseRequester()('Enter passphrase for key:')).resolves.toBeNull();
    cacheGitSshPassword('session-secret');
    await expect(createSilentPassphraseRequester()('Enter passphrase for key:')).resolves.toBe('session-secret');
  });
});
