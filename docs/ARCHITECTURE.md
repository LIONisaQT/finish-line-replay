# Architecture

Electron owns file system access and media tooling. The React renderer owns presentation, state, and playback. Shared pure core modules have no DOM or Electron imports. Renderer data reaches main only through the typed `window.api` bridge.
