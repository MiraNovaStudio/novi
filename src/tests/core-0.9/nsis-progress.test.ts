/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

interface PackageJson {
  scripts?: Record<string, string>;
  build?: {
    directories?: { buildResources?: string; output?: string };
    win?: {
      compression?: string;
      target?: Array<{ target?: string; arch?: string[] }>;
    };
    nsis?: {
      oneClick?: boolean;
      perMachine?: boolean;
      unicode?: boolean;
      include?: string;
      deleteAppDataOnUninstall?: boolean;
    };
  };
}

describe('NSIS installer progress and packaging', () => {
  const root = join(__dirname, '..', '..', '..');
  let packageJson: PackageJson;
  let installerNsh: string;

  beforeAll(() => {
    packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8')) as PackageJson;
    installerNsh = readFileSync(join(root, 'scripts', 'packaging', 'installer.nsh'), 'utf-8');
  });

  it('uses NSIS as the default Windows target', () => {
    const nsisTarget = packageJson.build?.win?.target?.find((t) => t.target === 'nsis');
    expect(nsisTarget).toBeDefined();
    expect(nsisTarget?.arch).toContain('x64');
    expect(packageJson.build?.win?.target?.some((t) => t.target === 'portable')).toBe(false);
  });

  it('compresses the app archive so 7-Zip extract progress can advance', () => {
    expect(packageJson.build?.win?.compression).toBe('normal');
    expect(packageJson.build?.win?.compression).not.toBe('store');
  });

  it('builds a per-user unicode NSIS installer, not a one-click wrapper', () => {
    expect(packageJson.build?.nsis?.oneClick).toBe(false);
    expect(packageJson.build?.nsis?.perMachine).toBe(false);
    expect(packageJson.build?.nsis?.unicode).toBe(true);
    expect(packageJson.build?.nsis?.deleteAppDataOnUninstall).toBe(false);
  });

  it('picks up installer.nsh from packaging build resources', () => {
    expect(packageJson.build?.directories?.buildResources).toBe('scripts/packaging');
    expect(packageJson.build?.nsis?.include).toBe('installer.nsh');
    expect(existsSync(join(root, 'scripts', 'packaging', 'installer.nsh'))).toBe(true);
  });

  it('writes installer artifacts to release/ instead of wiping dist/', () => {
    expect(packageJson.build?.directories?.output).toBe('release');
  });

  it('defines a smooth instfiles progress bar before the copy page', () => {
    expect(installerNsh).toContain('!macro customHeader');
    expect(installerNsh).toContain('MUI_INSTFILESPAGE_PROGRESSBAR');
    expect(installerNsh).toContain('MUI_UNINSTFILESPAGE_PROGRESSBAR');
    expect(installerNsh).toMatch(/!define MUI_INSTFILESPAGE_PROGRESSBAR "smooth"/);
  });

  it('prints PATH registration on the instfiles details list', () => {
    expect(installerNsh).toContain('SetDetailsPrint both');
    expect(installerNsh).toContain('Updating user PATH...');
    expect(installerNsh).toContain('nsExec::ExecToLog');
  });

  it('makes pack:win produce the NSIS installer', () => {
    expect(packageJson.scripts?.['pack:win']).toContain('--win nsis');
    expect(packageJson.scripts?.['pack:win']).not.toContain('--win portable');
    expect(packageJson.scripts?.['pack:win:portable']).toContain('--win portable');
  });
});

describe('buildit.sh installer target', () => {
  const root = join(__dirname, '..', '..', '..');
  let buildit: string;

  beforeAll(() => {
    buildit = readFileSync(join(root, 'buildit.sh'), 'utf-8');
  });

  it('exists and is a bash script', () => {
    expect(existsSync(join(root, 'buildit.sh'))).toBe(true);
    expect(buildit.startsWith('#!/bin/bash')).toBe(true);
  });

  it('builds NSIS for installer and win, not the portable EXE', () => {
    expect(buildit).toContain('win|installer)');
    const nsisFn = buildit.match(/pack_win_nsis\(\) \{[\s\S]*?\n\}/)?.[0];
    expect(nsisFn).toBeDefined();
    expect(nsisFn).toContain('electron-builder --win nsis --publish never');
    expect(nsisFn).not.toContain('--win portable');
  });

  it('keeps portable as its own target', () => {
    expect(buildit).toContain('portable)');
    expect(buildit).toContain('electron-builder --win portable --publish never');
  });

  it('skips code signing for Windows packs', () => {
    expect(buildit).toContain('ELECTRON_BUILDER_NSIS_SKIP_SIGNING=true');
    expect(buildit).toContain('CSC_IDENTITY_AUTO_DISCOVERY=false');
  });

  it('copies packaging icons before electron-builder runs', () => {
    expect(buildit).toContain('npm run copy:icon');
    const iconIdx = buildit.indexOf('npm run copy:icon');
    const nsisIdx = buildit.indexOf('--win nsis');
    expect(iconIdx).toBeGreaterThan(-1);
    expect(nsisIdx).toBeGreaterThan(iconIdx);
  });
});

