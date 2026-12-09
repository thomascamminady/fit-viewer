import * as vscode from 'vscode';
import { decodeFit, FitDecodeError, profileUnits } from '../core/fit';
import { buildActivityModel } from '../core/model';
import type { ActivityModel } from '../core/protocol';

export type LoadState = { kind: 'loaded'; model: ActivityModel } | { kind: 'error'; message: string; detail?: string };

const RELOAD_DEBOUNCE_MS = 300;

/** Last path segment of a URI, without relying on Node's `path` module. */
export function baseName(uri: vscode.Uri): string {
  return uri.path.slice(uri.path.lastIndexOf('/') + 1);
}

/**
 * A decoded FIT file. Shared by all editors showing the same file, and re-decoded when the
 * file changes on disk (e.g. a device sync rewrites it).
 */
export class FitDocument implements vscode.CustomDocument {
  private readonly changeEmitter = new vscode.EventEmitter<void>();
  /** Fires after the document has been re-decoded. */
  readonly onDidChange = this.changeEmitter.event;

  private readonly disposables: vscode.Disposable[] = [this.changeEmitter];
  private reloadTimer: ReturnType<typeof setTimeout> | undefined;
  private current: LoadState = { kind: 'error', message: 'Not loaded yet.' };

  private constructor(
    readonly uri: vscode.Uri,
    private readonly log: vscode.LogOutputChannel,
  ) {}

  static async open(uri: vscode.Uri, log: vscode.LogOutputChannel): Promise<FitDocument> {
    const document = new FitDocument(uri, log);
    await document.load();
    document.watch();
    return document;
  }

  get state(): LoadState {
    return this.current;
  }

  get fileName(): string {
    return baseName(this.uri);
  }

  async reload(): Promise<void> {
    await this.load();
    this.changeEmitter.fire();
  }

  private async load(): Promise<void> {
    const started = Date.now();
    try {
      const bytes = await vscode.workspace.fs.readFile(this.uri);
      const includeUnknownData = vscode.workspace
        .getConfiguration('fitViewer', this.uri)
        .get<boolean>('includeUnknownData', false);
      const { messages, warnings } = decodeFit(bytes, { includeUnknownData });
      const model = buildActivityModel(messages, { warnings, unitsFor: profileUnits });
      this.current = { kind: 'loaded', model };
      const rows = model.tables.reduce((sum, table) => sum + table.rows.length, 0);
      this.log.info(
        `Decoded ${this.uri.toString(true)}: ${rows} messages of ${model.tables.length} types in ${Date.now() - started} ms`,
      );
      for (const warning of warnings) {
        this.log.warn(`${this.fileName}: ${warning}`);
      }
    } catch (error) {
      if (error instanceof FitDecodeError) {
        this.current = { kind: 'error', message: error.message };
        this.log.warn(`${this.fileName}: ${error.message}`);
      } else {
        const message = error instanceof Error ? error.message : String(error);
        this.current = {
          kind: 'error',
          message: `Could not open the file: ${message}`,
          detail: error instanceof Error ? error.stack : undefined,
        };
        this.log.error(`Failed to load ${this.uri.toString(true)}`, error);
      }
    }
  }

  private watch(): void {
    const folder = vscode.Uri.joinPath(this.uri, '..');
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, this.fileName));
    const schedule = () => {
      clearTimeout(this.reloadTimer);
      this.reloadTimer = setTimeout(() => void this.reload(), RELOAD_DEBOUNCE_MS);
    };
    this.disposables.push(watcher, watcher.onDidChange(schedule), watcher.onDidCreate(schedule));
  }

  dispose(): void {
    clearTimeout(this.reloadTimer);
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    this.disposables.length = 0;
  }
}
