import { defineConfig } from "electron-vite";

export default defineConfig({
  main: {},
  preload: {
    build: {
      rolldownOptions: {
        output: { format: "cjs" },
      },
    },
  },
  renderer: { root: "src/renderer" },
});
