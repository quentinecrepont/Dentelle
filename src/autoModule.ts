import { autoInit } from "./index.js";
import { whenDocumentReady } from "./whenDocumentReady.js";

// Entry of dist/auto-module.js, what `import "dentelle/auto"` loads in a bundler.
// It takes autoInit from the main entry, so a bundle that also imports
// "dentelle" holds one copy of the library and one WebGL context. Like auto.ts,
// it exports nothing.
whenDocumentReady(() => autoInit());
