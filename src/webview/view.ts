/** One of the tabs (map, chart, data). Views render lazily the first time they are shown. */
export interface View {
  readonly available: boolean;
  /** Shown on the disabled tab when `available` is false. */
  readonly unavailableReason: string;
  /** Called after the view's panel became visible; resolves once it has rendered. */
  show(): Promise<void>;
  dispose(): void;
}
