/// <reference types="vite/client" />

// Vite's ambient types, which is where `import.meta.env` comes from. A triple-
// slash reference rather than `types: ["vite/client"]` in tsconfig: setting
// that field would replace the default set instead of adding to it, and
// vite.config.ts is in the same project and needs the Node types.
