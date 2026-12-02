// Global ambient types for renderer access to preload API

// Monaco Editor global (loaded via AMD)
/// <reference types="monaco-editor" />

export interface DirectoryEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  isDirectory: boolean;
  size: number;
}

export interface FileData {
  path: string;
  content: string;
  size: number;
  modified: Date;
}

export interface RecoveryFile {
  id: string;
  originalPath: string;
  timestamp: number;
  content: string;
}

export interface WorkspaceState {
  workspaceRoot: string | null;
  openFiles: Array<{
    filePath: string;
    content?: string;
    isDirty?: boolean;
    treeRoot?: string;
  }>;
  openTerminals: Array<{
    id: string;
    name: string;
    cwd?: string;
  }>;
  activeTabId: string | null;
  activeTabType: 'file' | 'terminal' | null;
  layout: {
    showGitPanel: boolean;
    gitPanelCollapsed?: boolean;
    showAiPanel?: boolean;
  };
  gitBranch?: string;
  lastSaved: string;
}

export interface GitStatus {
  isRepo: boolean;
  branch: string | null;
  files: GitFileStatus[];
  ahead: number;
  behind: number;
}

export interface GitFileStatus {
  path: string;
  status: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'staged';
  staged: boolean;
}

export interface GitOperationResult {
  success: boolean;
  error?: string;
  message?: string;
  messages?: string[];
}

export interface GitBranchList {
  current: string | null;
  defaultBranch: string | null;
  branches: string[];
  remotes: string[];
}

export interface GitCredentialRequest {
  type: 'password' | 'username' | 'passphrase';
  prompt: string;
  protocol?: string;
  host?: string;
  username?: string;
}

export interface GitCredentialResponse {
  username?: string;
  password?: string;
  cancelled: boolean;
}

export interface GitSshPasswordStatus {
  stored: boolean;
  remember: boolean;
  encryptionAvailable: boolean;
  unreadable?: boolean;
}

declare global {
  // Monaco Editor AMD global
  const monaco: typeof import('monaco-editor');
  
  interface Window {
    api: {
      getVersion: () => Promise<string>;
      toggleDevTools: () => Promise<void>;
      getCommandLineArgs: () => Promise<string[]>;
      getPlatform: () => Promise<string>;
      getHomeDirectory: () => Promise<string>;
      getShellType: () => Promise<string>;
      checkWslAvailable: () => Promise<boolean>;
      ping: () => Promise<string>;
      getSetting: <T = unknown>(key: string, defaults?: T) => Promise<T | undefined>;
      setSetting: (key: string, value: unknown) => Promise<unknown>;
      reportError: (message: string, stack?: string) => void;
      copyDiagnostics: () => Promise<string>;
      getCrashesDirectory: () => Promise<string>;
      // updateMenuForTab removed - using custom CSS menu bar in renderer
      readDirectory: (path: string) => Promise<DirectoryEntry[]>;
      selectDirectory: () => Promise<string | null>;
      openFile: () => Promise<string | null>;
      readFile: (filePath: string, encoding?: 'utf-8' | 'base64') => Promise<FileData>;
      saveFile: (filePath: string, content: string, encoding?: 'utf-8' | 'base64') => Promise<{ path: string; size: number; modified: Date }>;
      saveFileAs: (
        content: string,
        encoding?: 'utf-8' | 'base64',
        options?: { defaultPath?: string; filters?: { name: string; extensions: string[] }[]; forcedExtension?: string },
      ) => Promise<{ path: string; size: number; modified: Date } | null>;
      saveRecoveryFiles: (tabs: Array<{ filePath: string; content: string }>) => Promise<{ success: boolean }>;
      getRecoveryFiles: () => Promise<RecoveryFile[]>;
      deleteRecoveryFile: (id: string) => Promise<{ success: boolean }>;
      clearRecoveryFiles: () => Promise<{ success: boolean }>;
      createFile: (filePath: string) => Promise<{ success: boolean; path: string }>;
      createDirectory: (dirPath: string) => Promise<{ success: boolean; path: string }>;
      renameFile: (oldPath: string, newPath: string) => Promise<{ success: boolean; oldPath: string; newPath: string }>;
      deleteFile: (filePath: string, isDirectory: boolean) => Promise<{ success: boolean; path: string }>;
      gitGetStatus: (cwd: string) => Promise<GitStatus>;
      gitIsRepository: (cwd: string) => Promise<boolean>;
      gitStageFile: (cwd: string, filePath: string) => Promise<boolean>;
      gitUnstageFile: (cwd: string, filePath: string) => Promise<boolean>;
      gitCommit: (cwd: string, message: string) => Promise<GitOperationResult>;
      gitPush: (cwd: string) => Promise<GitOperationResult>;
      gitPull: (cwd: string) => Promise<GitOperationResult>;
      gitFetch: (cwd: string) => Promise<GitOperationResult>;
      gitGetDiff: (cwd: string, filePath?: string) => Promise<string>;
      gitListBranches: (cwd: string) => Promise<GitBranchList>;
      gitCheckoutBranch: (cwd: string, name: string) => Promise<GitOperationResult>;
      gitCreateBranch: (cwd: string, name: string) => Promise<GitOperationResult>;
      gitStartWatching: (repoPath: string) => Promise<void>;
      gitStopWatching: () => Promise<void>;
      gitOnChange: (callback: (event: { type: string; path: string }) => void) => void;
      gitRemoveChangeListener: () => void;
      gitManualRefresh: (cwd: string) => Promise<GitStatus>;
      gitFindRoot: (cwd: string) => Promise<string | null>;
      gitOnCredentialRequest: (callback: (request: GitCredentialRequest) => void) => void;
      gitRemoveCredentialListener: () => void;
      gitProvideCredentials: (response: GitCredentialResponse) => Promise<{ success: boolean }>;
      editorWatchFile: (filePath: string) => Promise<void>;
      editorUnwatchFile: (filePath: string) => Promise<void>;
      editorOnFileChanged: (callback: (filePath: string) => void) => void;
      editorRemoveFileChangedListener: () => void;
      fileTreeStartWatching: (rootPath: string, expandedPaths?: string[]) => Promise<void>;
      fileTreeStopWatching: () => Promise<void>;
      fileTreeOnChange: (callback: (event: { type: string; path: string }) => void) => void;
      fileTreeRemoveChangeListener: () => void;
      workspaceSave: (state: WorkspaceState) => Promise<{ success: boolean }>;
      workspaceLoad: () => Promise<WorkspaceState | null>;
      workspaceClear: () => Promise<{ success: boolean }>;
      workspaceGetPath: () => Promise<{ path: string }>;
      terminalHistoryLoadAll: (count: number) => Promise<string[]>;
      terminalHistorySaveAndQuit: (entries: Array<{ index: number; text: string }>) => void;
      onRequestTerminalHistoryForQuit: (callback: () => void) => void;
      removeRequestTerminalHistoryForQuitListener: () => void;
      windowMinimize: () => void;
      windowMaximize: () => void;
      windowClose: () => void;
      windowIsMaximized: () => Promise<boolean>;
      windowExpandRight: (width: number) => Promise<number>;
      windowShrinkRight: (width: number) => Promise<void>;
      toggleFullScreen: () => void;
      quit: () => void;
      // Terminal operations
      terminalCreate: (cwd?: string, cols?: number, rows?: number, customId?: string) => Promise<{ id: string }>;
      terminalWrite: (terminalId: string, data: string) => Promise<{ success: boolean }>;
      terminalResize: (terminalId: string, cols: number, rows: number) => Promise<{ success: boolean }>;
      terminalKill: (terminalId: string) => Promise<{ success: boolean }>;
      browseForExecutable: () => Promise<string | null>;
      browseForClaude: () => Promise<string | null>;
      browseForSshKey: () => Promise<string | null>;
      gitSshPasswordStatus: () => Promise<GitSshPasswordStatus>;
      gitSshPasswordSave: (password: string) => Promise<{ success: boolean; error?: string }>;
      gitSshPasswordForget: () => Promise<GitSshPasswordStatus>;
      gitSshPasswordRemember: (enabled: boolean) => Promise<GitSshPasswordStatus>;
      claudeInstallStatus: () => Promise<{ installed: boolean; path: string; version: string | null }>;
      claudeInstall: () => Promise<{ ok: boolean; status?: { installed: boolean; path: string; version: string | null }; error?: string }>;
      onClaudeInstallProgress: (callback: (progress: { received: number; total: number; done?: boolean; error?: string }) => void) => void;
      removeClaudeInstallProgressListener: () => void;
      claudeStatus: () => Promise<{ installed: boolean; signedIn: boolean; detail: string; binary?: string }>;
      claudeLogin: () => Promise<{ started: boolean; error?: string }>;
      claudeLoginSubmit: (text: string) => Promise<void>;
      claudeLoginCancel: () => Promise<void>;
      claudePrompt: (cwd: string, prompt: string) => Promise<{
        ok: boolean;
        text: string;
        files?: string[];
        reviews?: { path: string; before: string; after: string; existed: boolean }[];
      }>;
      claudeListSessions: (cwd: string) => Promise<{ id: string; summary: string; lastModified: number }[]>;
      claudeUseSession: (cwd: string, sessionId: string) => Promise<{ ok: boolean }>;
      claudePendingLoad: () => Promise<{ path: string; before: string; after: string; existed: boolean }[]>;
      claudePendingSave: (reviews: { path: string; before: string; after: string; existed: boolean }[]) => Promise<{ ok: boolean }>;
      onClaudeLoginOutput: (callback: (text: string) => void) => void;
      removeClaudeLoginOutputListener: () => void;
      terminalOnData: (callback: (terminalId: string, data: string) => void) => void;
      terminalRemoveDataListener: () => void;
      terminalOnPwd: (callback: (terminalId: string, pwd: string) => void) => void;
      terminalRemovePwdListener: () => void;
      terminalOnSshTitle: (callback: (terminalId: string, title: string | null) => void) => void;
      terminalRemoveSshTitleListener: () => void;
      terminalOnInitialCwd: (callback: (terminalId: string, cwd: string) => void) => void;
      terminalRemoveInitialCwdListener: () => void;
      terminalOnExit: (callback: (terminalId: string, exitCode: number) => void) => void;
      terminalRemoveExitListener: () => void;
      // Clipboard operations (async via IPC)
      clipboardReadText: () => Promise<string>;
      clipboardWriteText: (text: string) => Promise<{ success: boolean }>;
      // Menu command listener
      onMenuCommand: (callback: (command: string) => void) => void;
      removeMenuCommandListener: () => void;
      // CLI open command listener
      onOpenFromCli: (callback: (payload: OpenFromCliPayload) => void) => void;
      removeOpenFromCliListener: () => void;
      // Command stats operations
      commandStatsRecord: (command: string) => Promise<{ success: boolean }>;
      commandStatsGetTop: (limit?: number) => Promise<CommandStat[]>;
      commandStatsGetAll: () => Promise<CommandStats>;
      commandStatsClear: () => Promise<{ success: boolean }>;
      // Extension loading
      loadAllExtensions: () => Promise<any>;
    };
  }
}

export interface OpenFromCliPayload {
  newFile?: boolean;
  filePath?: string;
  openTerminal?: boolean;
  cwd?: string;
}

export interface CommandStat {
  command: string;
  count: number;
  lastUsed: string;
}

export interface CommandStats {
  [command: string]: {
    count: number;
    lastUsed: string;
  };
}

export {};
