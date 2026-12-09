# Personal AI Assistant – Frontend

Angular 17.3 (standalone components, signals, lazy routes, SSR-safe) frontend for the Flask backend in `D:\personal-ai-assistant`.

## Run

1. Start the backend: `cd D:\personal-ai-assistant` then `venv\Scripts\python app.py` (serves `http://127.0.0.1:5000/api/v1`).
2. Start the frontend: `npm start`, then open http://localhost:4200.
   Use port **4200**: the backend's CORS setting allows only `http://localhost:4200` by default.

The API URL lives in `src/environments/environment.ts`. No secrets are stored in the frontend.

## Build

`npm run build` creates a production build in `dist/personal-ai-frontend` (browser + SSR server, routes prerendered).

## Structure

```
src/app/
  core/        config (API_BASE_URL), interceptors (X-User-Id, friendly errors, SSR skip),
               models (backend response types), services (one per backend module), utils (IST time, loader)
  shared/      components (icon, charts, chat-thread, modal, tag-input, state views, toasts), pipes
  layout/      main-layout, sidebar, header (notifications, theme toggle)
  features/    dashboard, chatbot, schedule-management, activity-tracker,
               schedule-assistant, productivity, personal-memory, settings
```

See [docs/API_MAPPING.md](docs/API_MAPPING.md) for which screen calls which backend endpoint.
