import { defineConfig, type Plugin } from "vite";

/**
 * Removes comments, indentation and blank lines from the GLSL sources.
 * Bundlers cannot minify text inside strings, so without this step every
 * application using Dentelle would ship the shader comments.
 */
function minifyGlsl(): Plugin {
  return {
    name: "dentelle:minify-glsl",
    transform(code, id) {
      if (!id.includes("/src/shaders/")) return null;
      return code.replace(
        /`(#version 300 es[\s\S]*?)`/g,
        (_match, source: string) => {
          const lines = source
            .split("\n")
            .map((line) => line.replace(/\/\/.*$/, "").trim())
            .filter((line) => line.length > 0);
          // GLSL directives such as #version must stay on their own line.
          return `\`${lines.join("\n")}\n\``;
        },
      );
    },
  };
}

// Two builds, so that no file imports a shared chunk:
//   vite build              dist/index.js, the library ("dentelle"), and
//                           dist/auto-module.js ("dentelle/auto" in a bundler),
//                           which imports index.js: one copy of the library.
//   vite build --mode auto  dist/auto.js, for a <script> tag (unpkg, jsDelivr,
//                           self-hosting). It must work from any URL and when
//                           copied alone, so it carries the whole library.
export default defineConfig(({ mode }) => {
  const auto = mode === "auto";
  return {
    plugins: [minifyGlsl()],
    build: {
      lib: {
        entry: auto
          ? { auto: "src/auto.ts" }
          : { index: "src/index.ts", "auto-module": "src/autoModule.ts" },
        formats: ["es"],
        fileName: (_format, name) => `${name}.js`,
      },
      outDir: "dist",
      // The second build adds to the first one's output.
      emptyOutDir: !auto,
      rollupOptions: auto
        ? {}
        : {
          output: {
            // Every library module stays in index.js. Without this, the
            // modules both entries use would go to a third, shared chunk.
            manualChunks: (id) =>
              /[/\\]src[/\\]/.test(id) && !/(autoModule|whenDocumentReady)\.ts$/.test(id)
                ? "index"
                : undefined,
          },
        },
    },
  };
});
