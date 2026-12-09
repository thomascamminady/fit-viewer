/** The API VS Code injects into webviews. */
interface VsCodeWebviewApi<State> {
  postMessage(message: unknown): void;
  getState(): State | undefined;
  setState(state: State): void;
}

declare function acquireVsCodeApi<State = unknown>(): VsCodeWebviewApi<State>;

/** Stylesheets are bundled by esbuild into dist/webview.css. */
declare module '*.css';
