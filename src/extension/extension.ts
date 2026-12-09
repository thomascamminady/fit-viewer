import * as vscode from 'vscode';
import type { ViewId } from '../core/protocol';
import { FitEditorProvider, type WebviewEvent } from './fitEditorProvider';

/** Returned from `activate`; used by the integration tests to observe the webviews. */
export interface FitViewerApi {
  onWebviewEvent: vscode.Event<WebviewEvent>;
  showView(uri: vscode.Uri, view: ViewId): boolean;
}

export function activate(context: vscode.ExtensionContext): FitViewerApi {
  const log = vscode.window.createOutputChannel('FIT File Viewer', { log: true });
  const provider = new FitEditorProvider(context.extensionUri, log);

  context.subscriptions.push(
    log,
    provider,
    vscode.window.registerCustomEditorProvider(FitEditorProvider.viewType, provider, {
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: true,
    }),
  );

  return {
    onWebviewEvent: provider.onWebviewEvent,
    showView: (uri, view) => provider.showView(uri, view),
  };
}

export function deactivate(): void {
  // Everything is disposed through context.subscriptions.
}
