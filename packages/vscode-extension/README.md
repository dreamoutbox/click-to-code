# Click to Code (VS Code Extension)

Receives element source locations from the Click to Code Chrome extension over a local WebSocket server and highlights the matching lines in VS Code.

## Features

- Activity Bar control panel to configure listening address (`127.0.0.1`, `0.0.0.0`, etc.), port, highlight duration, and shared auth token.
- Mandatory shared-secret token authentication when listening on non-loopback addresses.
- Multi-root routing (`./frontend`, `./admin-dashboard`, etc.) with optional browser origin patterns (`localhost:3000`, `localhost:3001`).
- Temporary line highlight decoration and status bar indicator.
