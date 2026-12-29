// The lab layout (apps/game/src/lab/config.ts) reads Vite's import.meta.env. The server
// imports only the layout data and never calls that code, so one field is declared here.
interface ImportMeta {
  readonly env: { readonly DEV: boolean };
}
