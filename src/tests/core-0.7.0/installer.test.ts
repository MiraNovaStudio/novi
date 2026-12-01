/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

interface NsisConfig {
  oneClick?: boolean;
  perMachine?: boolean;
  unicode?: boolean;
  runAfterFinish?: boolean;
  allowToChangeInstallationDirectory?: boolean;
  createDesktopShortcut?: boolean;
  createStartMenuShortcut?: boolean;
  installerIcon?: string;
  uninstallerIcon?: string;
  installerHeaderIcon?: string;
  shortcutName?: string;
  uninstallDisplayName?: string;
  allowElevation?: boolean;
  deleteAppDataOnUninstall?: boolean;
  include?: string;
}

interface PackageJson {
  scripts?: Record<string, string>;
  build?: {
    win?: {
      icon?: string;
      signAndEditExecutable?: boolean;
      compression?: string;
      target?: Array<{ target?: string; arch?: string[] }>;
    };
    nsis?: NsisConfig;
    afterPack?: string;
    extraResources?: Array<{ from: string; to: string }>;
  };
}

describe('Windows Installer Configuration', () => {
  let packageJson: PackageJson;

  beforeAll(() => {
    const raw = readFileSync(join(__dirname, '..', '..', '..', 'package.json'), 'utf-8');
    packageJson = JSON.parse(raw);
  });

  describe('NSIS installer settings', () => {
    it('should have NSIS config with assisted installer (not one-click)', () => {
      expect(packageJson.build?.nsis).toBeDefined();
      expect(packageJson.build?.nsis?.oneClick).toBe(false);
    });

    it('should allow changing installation directory', () => {
      expect(packageJson.build?.nsis?.allowToChangeInstallationDirectory).toBe(true);
    });

    it('should create desktop and start menu shortcuts', () => {
      expect(packageJson.build?.nsis?.createDesktopShortcut).toBe(true);
      expect(packageJson.build?.nsis?.createStartMenuShortcut).toBe(true);
    });

    it('should display as "Novi" in shortcuts and Add/Remove Programs', () => {
      expect(packageJson.build?.nsis?.shortcutName).toBe('Novi');
      expect(packageJson.build?.nsis?.uninstallDisplayName).toBe('Novi');
    });

    it('should allow elevation for install/uninstall', () => {
      expect(packageJson.build?.nsis?.allowElevation).toBe(true);
    });

    it('should keep AppData settings across uninstall and reinstall', () => {
      expect(packageJson.build?.nsis?.deleteAppDataOnUninstall).toBe(false);
    });

    it('should install per-user with a unicode NSIS wizard', () => {
      expect(packageJson.build?.nsis?.perMachine).toBe(false);
      expect(packageJson.build?.nsis?.unicode).toBe(true);
      expect(packageJson.build?.nsis?.runAfterFinish).toBe(true);
    });

    it('should include the custom installer.nsh script', () => {
      expect(packageJson.build?.nsis?.include).toBe('installer.nsh');
    });

    it('should use icon.ico for installer icons', () => {
      expect(packageJson.build?.nsis?.installerIcon).toContain('icon.ico');
      expect(packageJson.build?.nsis?.uninstallerIcon).toContain('icon.ico');
    });
  });

  describe('Windows exe icon embedding', () => {
    it('should have signAndEditExecutable disabled (rcedit used via afterPack)', () => {
      expect(packageJson.build?.win?.signAndEditExecutable).toBe(false);
    });

    it('should have an afterPack hook for icon embedding', () => {
      expect(packageJson.build?.afterPack).toBeDefined();
      expect(packageJson.build?.afterPack).toContain('after-pack');
    });

    it('should have after-pack.js script present', () => {
      const afterPackPath = join(__dirname, '..', '..', '..', 'scripts', 'after-pack.js');
      expect(existsSync(afterPackPath)).toBe(true);
    });
  });

  describe('build scripts', () => {
    it('should have pack:win:installer script for NSIS builds', () => {
      expect(packageJson.scripts?.['pack:win:installer']).toBeDefined();
      expect(packageJson.scripts?.['pack:win:installer']).toContain('--win nsis');
    });

    it('should have pack:win script for NSIS installer builds', () => {
      expect(packageJson.scripts?.['pack:win']).toBeDefined();
      expect(packageJson.scripts?.['pack:win']).toContain('--win nsis');
    });

    it('should have pack:win:portable script for portable builds', () => {
      expect(packageJson.scripts?.['pack:win:portable']).toBeDefined();
      expect(packageJson.scripts?.['pack:win:portable']).toContain('--win portable');
    });
  });

  describe('extra resources', () => {
    it('should include LICENSE in the install directory', () => {
      expect(packageJson.build?.extraResources).toBeDefined();
      const licenseResource = packageJson.build?.extraResources?.find(
        (r) => r.from === 'LICENSE'
      );
      expect(licenseResource).toBeDefined();
    });
  });

  describe('NSIS custom script', () => {
    it('should have installer.nsh for running app detection', () => {
      const nshPath = join(__dirname, '..', '..', '..', 'scripts', 'packaging', 'installer.nsh');
      expect(existsSync(nshPath)).toBe(true);
    });

    it('installer.nsh should check for running Novi process', () => {
      const nshPath = join(__dirname, '..', '..', '..', 'scripts', 'packaging', 'installer.nsh');
      const content = readFileSync(nshPath, 'utf-8');
      expect(content).toContain('customInit');
      expect(content).toContain('customUnInit');
      expect(content).toContain('NoviEditor.exe');
      expect(content).toContain('taskkill');
    });

    it('installer.nsh should use a smooth MUI progress bar', () => {
      const nshPath = join(__dirname, '..', '..', '..', 'scripts', 'packaging', 'installer.nsh');
      const content = readFileSync(nshPath, 'utf-8');
      expect(content).toContain('customHeader');
      expect(content).toContain('MUI_INSTFILESPAGE_PROGRESSBAR');
      expect(content).toContain('"smooth"');
    });

    it('installer.nsh must not delete AppData on uninstall', () => {
      const nshPath = join(__dirname, '..', '..', '..', 'scripts', 'packaging', 'installer.nsh');
      const content = readFileSync(nshPath, 'utf-8');
      expect(content).toMatch(/must survive reinstall/i);
      expect(content).not.toMatch(/RMDir.*AppData/i);
    });

    it('installer.nsh should install the novi CLI wrapper and register it on PATH', () => {
      const nshPath = join(__dirname, '..', '..', '..', 'scripts', 'packaging', 'installer.nsh');
      const content = readFileSync(nshPath, 'utf-8');
      expect(content).toContain('customInstall');
      expect(content).toContain('customUnInstall');
      expect(content).toContain('novi.cmd');
      expect(content).toContain('--novi-cli');
      expect(content).toContain("'Path','User'");
    });

    it('installer.nsh should install an extensionless bash wrapper for git-bash', () => {
      const nshPath = join(__dirname, '..', '..', '..', 'scripts', 'packaging', 'installer.nsh');
      const content = readFileSync(nshPath, 'utf-8');
      expect(content).toContain('$INSTDIR\\novi"');
      expect(content).toContain('#!/bin/bash');
      expect(content).toContain('dirname');
    });
  });
});
