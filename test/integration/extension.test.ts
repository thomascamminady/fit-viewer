/**
 * End-to-end tests in a real VS Code: open FIT files with the custom editor and wait for the
 * webview to report that each view rendered. Any script error or Content-Security-Policy
 * violation inside the webview is reported back and fails the test.
 */
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { FitViewerApi } from '../../src/extension/extension';
import type { WebviewEvent } from '../../src/extension/fitEditorProvider';
import { buildActivityFit } from '../fixtures/synthetic';

const VIEW_TYPE = 'fitViewer.fitEditor';
// Bundled to out/test/integration/, three levels below the repository root.
const REAL_ACTIVITY = path.resolve(__dirname, '../../../test/fixtures/TRACKR_Fenix7Pro_Race.fit');

let api: FitViewerApi;
let tmp: string;
const events: WebviewEvent[] = [];

function waitFor(predicate: (event: WebviewEvent) => boolean, what: string, timeoutMs = 30_000): Promise<WebviewEvent> {
  const seen = events.find(predicate);
  if (seen) {
    return Promise.resolve(seen);
  }
  return new Promise((resolve, reject) => {
    const subscription = api.onWebviewEvent((event) => {
      if (predicate(event)) {
        clearTimeout(timer);
        subscription.dispose();
        resolve(event);
      }
    });
    const timer = setTimeout(() => {
      subscription.dispose();
      reject(new Error(`Timed out waiting for ${what}. Events so far: ${JSON.stringify(events)}`));
    }, timeoutMs);
  });
}

function rendered(uri: vscode.Uri, view: string): Promise<WebviewEvent> {
  return waitFor(
    (e) => e.uri === uri.toString() && e.type === 'rendered' && e.view === view,
    `${view} view of ${uri.fsPath}`,
  );
}

function assertNoWebviewErrors(uri: vscode.Uri): void {
  const errors = events.filter((e) => e.uri === uri.toString() && e.type === 'error');
  assert.deepEqual(errors, [], 'the webview reported errors');
}

function writeTemp(name: string, bytes: Uint8Array): vscode.Uri {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, bytes);
  return vscode.Uri.file(file);
}

async function openWithViewer(uri: vscode.Uri): Promise<void> {
  await vscode.commands.executeCommand('vscode.openWith', uri, VIEW_TYPE);
}

suite('FIT File Viewer', () => {
  suiteSetup(async () => {
    const extension = vscode.extensions.getExtension<FitViewerApi>('thomascamminady.fit-viewer');
    assert.ok(extension, 'extension not found');
    api = await extension.activate();
    api.onWebviewEvent((event) => events.push(event));
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fit-viewer-test-'));
  });

  setup(() => {
    events.length = 0;
  });

  teardown(async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  suiteTeardown(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  test('is the default editor for .fit files', async () => {
    const uri = writeTemp('default.fit', buildActivityFit());
    await vscode.commands.executeCommand('vscode.open', uri);
    await rendered(uri, 'map');
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    assert.ok(input instanceof vscode.TabInputCustom, 'active tab is not a custom editor');
    assert.equal(input.viewType, VIEW_TYPE);
  });

  test('renders the map, chart and data views of a real activity', async () => {
    const uri = vscode.Uri.file(REAL_ACTIVITY);
    await openWithViewer(uri);
    await rendered(uri, 'map');
    for (const view of ['chart', 'data'] as const) {
      assert.ok(api.showView(uri, view));
      await rendered(uri, view);
    }
    assertNoWebviewErrors(uri);
  });

  test('opens on the chart when the file has no GPS data', async () => {
    const uri = writeTemp('indoor.fit', buildActivityFit({ gps: false, sport: 'cycling', subSport: 'indoorCycling' }));
    await openWithViewer(uri);
    await rendered(uri, 'chart');
    assert.ok(!events.some((e) => e.uri === uri.toString() && e.type === 'rendered' && e.view === 'map'));
    assertNoWebviewErrors(uri);
  });

  test('shows what it can of a truncated file', async () => {
    const uri = writeTemp('truncated.fit', fs.readFileSync(REAL_ACTIVITY).subarray(0, 30_000));
    await openWithViewer(uri);
    await rendered(uri, 'map');
    assertNoWebviewErrors(uri);
  });

  test('shows an error page for files that are not FIT', async () => {
    const uri = writeTemp('not-a-fit.fit', new TextEncoder().encode('just some text'));
    await openWithViewer(uri);
    await rendered(uri, 'error');
    assertNoWebviewErrors(uri);
  });

  test('reloads when the file changes on disk', async () => {
    const uri = writeTemp('changing.fit', buildActivityFit({ gps: false }));
    await openWithViewer(uri);
    await rendered(uri, 'chart');
    events.length = 0;
    fs.writeFileSync(uri.fsPath, buildActivityFit({ gps: true }));
    // The chart stays selected after the reload; what matters is that the webview re-renders.
    await waitFor((e) => e.uri === uri.toString() && e.type === 'rendered', 'a re-render after the file changed');
    assertNoWebviewErrors(uri);
  });

  test('can show the same file in two editors', async () => {
    const uri = writeTemp('split.fit', buildActivityFit());
    await openWithViewer(uri);
    await rendered(uri, 'map');
    events.length = 0;
    await vscode.commands.executeCommand('vscode.openWith', uri, VIEW_TYPE, vscode.ViewColumn.Beside);
    await rendered(uri, 'map');
    assertNoWebviewErrors(uri);
  });
});
