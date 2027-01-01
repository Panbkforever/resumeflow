#!/usr/bin/env bash
# Shared by the Finder launcher and development commands. Finder / Terminal may
# not inherit the dependency paths supplied to the Codex agent environment.
resumeflow_runtime="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies"
if [ -x "$resumeflow_runtime/bin/fallback/pnpm" ]; then
  export PATH="$resumeflow_runtime/bin/fallback:$PATH"
fi
# Prefer the standalone Node executable: the app's signed embedded executable
# cannot load Vite / Rollup's third-party native modules.
if [ -x "$resumeflow_runtime/node/bin/node" ]; then
  export PATH="$resumeflow_runtime/node/bin:$PATH"
fi
for resumeflow_bin in /opt/homebrew/bin /usr/local/bin "$HOME/.local/bin" /opt/miniconda3/bin; do
  if [ -d "$resumeflow_bin" ]; then
    export PATH="$PATH:$resumeflow_bin"
  fi
done
unset resumeflow_runtime resumeflow_bin
