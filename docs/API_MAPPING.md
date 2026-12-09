# Frontend ↔ Backend API mapping

Backend: Flask app at `D:\personal-ai-assistant`. It was read but never modified. All routes are registered under `/api/v1` in `app/routes/__init__.py`.

- **Base URL:** `http://127.0.0.1:5000/api/v1`. It is set once in `src/environments/environment.ts` and read through the `API_BASE_URL` token.
- **User:** every request carries the header `X-User-Id` (default `1`). `userIdInterceptor` adds it, and the user can change it in Settings. The backend has no authentication yet.
- **Response envelope:** `{ success, data, error: {code, message, details}, meta }`. `ApiService` unwraps `data`, and `errorInterceptor` turns failures into a user-friendly `AppError`.
- **CORS:** the backend only allows `http://localhost:4200` (its `CORS_ORIGINS` default). Run `ng serve` on port 4200.

## Module 1 – AI Chatbot → `ChatService` (`chat_routes.py`)
| Method | Endpoint | Used for |
|---|---|---|
| POST | `/chat/messages` `{message, session_id?}` | Send a message. The backend detects the intent and routes it to the right module. Confirmation replies ("yes"/"no") also go through this endpoint. |
| GET | `/chat/sessions?limit&offset` | Conversation history list |
| POST | `/chat/sessions` `{title?}` | Available but not called: sending a message without `session_id` already creates a session |
| GET | `/chat/sessions/{id}/messages?limit` | Load a conversation |
| DELETE | `/chat/sessions/{id}` | Clear a conversation |
| GET | `/chat/history/search?q` | Search past messages |

There is no "mode" or "language" parameter. Motivation, focus help and Tamil replies are triggered by the message text (intent `MOTIVATION`, automatic language detection) and by `preferred_language` in the profile.

## Module 2 – Schedule upload & management → `ScheduleService` (`schedule_routes.py`)
| Method | Endpoint | Used for |
|---|---|---|
| POST | `/schedules/upload` (multipart, field `file`) | Upload pdf/xlsx/csv/docx. 201 = new preview, 200 = pending preview shown again, 409 = already imported (duplicate warning) |
| GET | `/schedules/documents` | Uploaded documents list |
| GET | `/schedules/documents/{id}/preview` | Extracted entries, rejected rows, warnings |
| POST | `/schedules/documents/{id}/approve` `{title?, entries?}` | Save the reviewed (possibly edited) entries |
| POST | `/schedules/documents/{id}/reject` | Discard a preview |
| GET / PATCH | `/schedules/plans`, `/schedules/plans/{id}` `{is_active}` | Plans list and pause/activate |
| GET | `/schedules?date=` · `/schedules/week?date=` | Day and week views |
| POST | `/schedules/items` | Add an activity manually |
| GET | `/schedules/items/{id}` | Change history |
| PATCH | `/schedules/items/{id}` | Edit, or mark completed/skipped |
| DELETE / POST | `/schedules/items/{id}`, `/schedules/items/{id}/restore` | Cancel / restore |

## Module 3 – Activity tracker → `ActivityService` (`activity_routes.py`)
| Method | Endpoint | Used for |
|---|---|---|
| GET | `/activities?date=` | Daily view: goals, activities, check-in slots |
| GET | `/activities/checkins/pending?date=` | Reminders for hours still waiting for a check-in |
| POST | `/activities/checkins` `{response, date?, start_time?}` | Hourly check-in (409 → offer a correction instead) |
| PATCH | `/activities/{id}` `{category?, user_response?, reason?}` | Corrections, and filling in missed hours |
| GET | `/activities/{id}` | Load an activity for correction |
| POST / PATCH / DELETE | `/activities/goals`, `/activities/goals/{id}` | Daily goals |

## Module 4 – Schedule assistant → `AssistantService` (`assistant_routes.py`)
| Method | Endpoint | Used for |
|---|---|---|
| GET | `/assistant/current` · `/assistant/today` · `/assistant/tomorrow` | Now/next card and the plan with past/pending items |
| POST | `/assistant/schedule-update` | Propose a change. Returns `pending_confirmation`, `ambiguous`, `not_found` or `no_changes`. Nothing is applied yet. |
| GET | `/assistant/actions/pending` | Show a pending proposal (including ones made in chat) |
| POST | `/assistant/actions/{id}/confirm` · `/cancel` | Apply or discard. 409 means the proposal expired or the entry changed. |

Natural-language questions in this module go through `/chat/messages`, using the same confirmation flow.

## Module 5 – Productivity → `ProductivityService` (`productivity_routes.py`)
| Method | Endpoint | Used for |
|---|---|---|
| GET | `/productivity/reports/daily/live?date=` | Measured daily metrics: focus %, minutes, adherence, plan vs actual |
| GET / POST | `/productivity/reports/daily` | Stored daily report with AI feedback (404 = not generated yet → "Generate" button) |
| GET | `/productivity/weekly?date=&include_ai=` · `/productivity/monthly` | Period analysis and AI insights |
| GET | `/productivity/trends?days=` | 7/14/30-day trend chart and trend directions |
| GET | `/productivity/time-wastage?start_date&end_date` | "When distractions happen" chart |

The frontend never computes metrics. "Focus score" is the backend's `focus_ratio_percent`, because the backend has no separate "productivity score".

## Module 6 – Personal memory → `MemoryService` (`memory_routes.py`)
| Method | Endpoint | Used for |
|---|---|---|
| GET / PUT | `/memory/profile` | Profile, preferences, goals, learning interests, reply language |
| GET | `/memory/memories?category=&q=&include_inactive=` | List, filter and search |
| POST / PATCH / DELETE | `/memory/memories`, `/memory/memories/{id}` | Create, edit/archive, delete |

Memories are only created explicitly. The chatbot reads relevant memories on the server side, so the frontend doesn't need to pass them.

## Dashboard (no dedicated backend API; combines existing endpoints)
`/assistant/today`, `/assistant/current`, `/productivity/reports/daily/live`, `/productivity/trends?days=7`, `/memory/profile`.

## Shared → `NotificationService` (`notification_routes.py`, `health_routes.py`)
`GET /notifications` (polled every 60 s), `POST /notifications/{id}/read`, `PATCH /notifications/{id}`, `POST /notifications/read-all`, `GET /health`, `GET /scheduler/status`, `POST /scheduler/run`.
