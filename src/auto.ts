import { autoInit } from "./autoInit.js";
import { whenDocumentReady } from "./whenDocumentReady.js";

// Entry of dist/auto.js, for <script type="module" src="https://unpkg.com/dentelle@0.7">
// and for self-hosting. Built on its own, it carries the whole library. It
// exports nothing: loading the script is what starts the ribbons.
whenDocumentReady(() => autoInit());
