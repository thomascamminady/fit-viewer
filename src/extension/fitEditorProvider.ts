import * as vscode from 'vscode';
import { toCsv } from '../core/csv';
import { formatCount } from '../core/format';
import { isWebviewMessage, type HostMessage, type MapConfig, type ViewId, type WebviewMessage } from '../core/protocol';
import { FitDocument } from './fitDocument';
import { createNonce, renderHtml } from './html';

/** Something a webview reported; exposed to the integration tests through the extension's API. */
export type WebviewEvent =
  { uri: string; type: 'rendered'; view: ViewId | 'error' } | { uri: string; type: 'error'; message: string };

export class FitEditorProvider implements vscode.CustomReadonlyEditorProvider<FitDocument>, vscode.Disposable {
  static readonly viewType = 'fitViewer.fitEditor';

  private readonly documents = new Set<FitDocument>();
  private readonly panels = new Map<string, Set<vscode.WebviewPanel>>();
  private readonly eventEmitter = new vscode.EventEmitter<WebviewEvent>();
  readonly onWebviewEvent = this.eventEmitter.event;
  private readonly disposables: vscode.Disposable[] = [this.eventEmitter];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly log: vscode.LogOutputChannel,
  ) {
    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        for (const document of this.documents) {
          if (event.affectsConfiguration('fitViewer.includeUnknownData', document.uri)) {
            void document.reload();
          } else if (event.affectsConfiguration('fitViewer.map')) {
            this.broadcast(document);
          }
        }
      }),
    );
  }

  async openCustomDocument(uri: vscode.Uri): Promise<FitDocument> {
    const document = await FitDocument.open(uri, this.log);
    this.documents.add(document);
    return document;
  }

  resolveCustomEditor(document: FitDocument, panel: vscode.WebviewPanel): void {
    const webview = panel.webview;
    const dist = vscode.Uri.joinPath(this.extensionUri, 'dist');
    webview.options = { enableScripts: true, localResourceRoots: [dist] };
    webview.html = renderHtml({
      cspSource: webview.cspSource,
      nonce: createNonce(),
      scriptUri: webview.asWebviewUri(vscode.Uri.joinPath(dist, 'webview.js')).toString(),
      styleUri: webview.asWebviewUri(vscode.Uri.joinPath(dist, 'webview.css')).toString(),
      title: document.fileName,
    });

    const key = document.uri.toString();
    const panels = this.panels.get(key) ?? new Set();
    panels.add(panel);
    this.panels.set(key, panels);

    const subscriptions = [
      webview.onDidReceiveMessage((message: unknown) => {
        if (isWebviewMessage(message)) {
          void this.handleMessage(document, panel, message);
        }
      }),
      document.onDidChange(() => void this.post(panel, this.stateMessage(document))),
    ];

    panel.onDidDispose(() => {
      for (const subscription of subscriptions) {
        subscription.dispose();
      }
      panels.delete(panel);
      if (panels.size === 0) {
        this.panels.delete(key);
        this.documents.delete(document);
      }
    });
  }

  /** Switch every open editor of `uri` to `view`. Used by the integration tests. */
  showView(uri: vscode.Uri, view: ViewId): boolean {
    const panels = this.panels.get(uri.toString());
    panels?.forEach((panel) => void this.post(panel, { type: 'showView', view }));
    return (panels?.size ?? 0) > 0;
  }

  private async handleMessage(
    document: FitDocument,
    panel: vscode.WebviewPanel,
    message: WebviewMessage,
  ): Promise<void> {
    const uri = document.uri.toString();
    switch (message.type) {
      case 'ready':
        await this.post(panel, this.stateMessage(document));
        break;
      case 'rendered':
        this.eventEmitter.fire({ uri, type: 'rendered', view: message.view });
        break;
      case 'log':
        if (message.level === 'error') {
          this.log.error(`[webview] ${message.message}`);
          this.eventEmitter.fire({ uri, type: 'error', message: message.message });
        } else {
          this.log[message.level](`[webview] ${message.message}`);
        }
        break;
      case 'copyCsv':
        await this.copyCsv(document, message.table);
        break;
      case 'saveCsv':
        await this.saveCsv(document, message.table);
        break;
      case 'reopenWith':
        await vscode.commands.executeCommand('workbench.action.reopenWithEditor', document.uri);
        break;
    }
  }

  private stateMessage(document: FitDocument): HostMessage {
    const state = document.state;
    if (state.kind === 'error') {
      return { type: 'error', fileName: document.fileName, message: state.message, detail: state.detail };
    }
    return { type: 'load', fileName: document.fileName, model: state.model, map: this.mapConfig() };
  }

  private mapConfig(): MapConfig {
    const config = vscode.workspace.getConfiguration('fitViewer.map');
    return {
      tileUrl: config.get<string>('tileUrl', '').trim(),
      attribution: config.get<string>('attribution', ''),
    };
  }

  private broadcast(document: FitDocument): void {
    this.panels.get(document.uri.toString())?.forEach((panel) => void this.post(panel, this.stateMessage(document)));
  }

  private async post(panel: vscode.WebviewPanel, message: HostMessage): Promise<void> {
    try {
      await panel.webview.postMessage(message);
    } catch {
      // The panel was disposed while we were posting; nothing to do.
    }
  }

  private findTable(document: FitDocument, name: string) {
    const state = document.state;
    return state.kind === 'loaded' ? state.model.tables.find((table) => table.name === name) : undefined;
  }

  private async copyCsv(document: FitDocument, name: string): Promise<void> {
    const table = this.findTable(document, name);
    if (!table) {
      return;
    }
    await vscode.env.clipboard.writeText(toCsv(table));
    void vscode.window.showInformationMessage(`Copied ${formatCount(table.rows.length)} ${name} rows as CSV.`);
  }

  private async saveCsv(document: FitDocument, name: string): Promise<void> {
    const table = this.findTable(document, name);
    if (!table) {
      return;
    }
    const stem = document.fileName.replace(/\.fit$/i, '');
    const target = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.joinPath(document.uri, '..', `${stem}_${name}.csv`),
      filters: { CSV: ['csv'] },
      saveLabel: 'Export CSV',
    });
    if (!target) {
      return;
    }
    try {
      await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(toCsv(table)));
      void vscode.window.showInformationMessage(
        `Exported ${formatCount(table.rows.length)} rows to ${target.fsPath || target.path}.`,
      );
    } catch (error) {
      void vscode.window.showErrorMessage(`Could not write ${target.toString(true)}: ${String(error)}`);
    }
  }

  dispose(): void {
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
  }
}
