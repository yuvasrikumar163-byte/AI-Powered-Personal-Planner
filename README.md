# MyLife Planner — AI-Powered Personal Planner

A local-first full-stack personal productivity application that brings task scheduling, reminders, career tracking, learning goals, portfolio projects, focus sessions and AI-assisted planning into a single responsive dashboard.

The project uses a dependency-light Python backend, SQLite persistence and a vanilla JavaScript frontend. A conversational planning agent supports quick commands without an AI model and optional natural-language requests through Ollama. Schedule changes are validated, previewed and applied only after the user approves them.

## Features
## Application Preview

### Personal Productivity Dashboard

![Dashboard](public/screenshots/dashboard.png)

### AI-Powered Planning Assistant

![AI Assistant](public/screenshots/ai-assistant.png)

| Feature | Description |
| --- | --- |
| Daily planner | Create, edit, complete, delete and reschedule tasks with priorities and durations |
| Calendar | Day, week and month views; recurring task occurrences |
| Smart reminders | In-app reminders and permission-based browser notifications |
| Career tracker | Individual or batch job application logs, statuses and progress toward a configurable goal |
| Study tracker | Courses, certifications, deadlines, hours and completion |
| Project tracker | Projects, milestones and deadlines |
| Focus timer | Configurable Pomodoro focus and break sessions |
| Progress analytics | Daily, weekly and monthly task, application and focus metrics |
| Weekend mode | Optional lighter routines for Saturdays and Sundays |
| Scheduling optimizer | Deterministic priority-based schedule recommendations that preserve fixed commitments |
| Planner Agent | Chat interface for adding, moving, completing, reopening or skipping task occurrences |
| Local data | SQLite persistence, revision-checked writes, JSON backup and restore |

## Technology stack

- **Frontend:** HTML5, CSS3, vanilla JavaScript
- **Backend:** Python 3.11+, HTTP JSON API using the standard library
- **Database:** SQLite
- **Scheduling:** priority-based optimizer, recurring occurrence engine, structured action validation
- **Optional generative AI:** Ollama local LLM API
- **Tests:** Python unittest, Node.js assertions, optional Playwright browser tests

## Architecture

~~~text
Browser dashboard / planner chat
             |
             | HTTP JSON
             v
    Python local HTTP server
       |                |
       v                v
    SQLite       Planner Agent (optional Ollama)
    planner.db   Proposal -> validation -> approval -> saved changes
~~~

The backend serves static files and exposes these local endpoints:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | /api/health | Server status and local AI configuration |
| GET | /api/state | Read planner data and revision |
| POST | /api/state | Save updated state with optimistic revision checking |
| POST | /api/assistant | Optional local AI scheduling advice |
| POST | /api/planner-agent | Return validated schedule-change proposals without a direct database write |

SQLite stores task templates, per-occurrence overrides, tracker entries and settings in a revisioned JSON document. This approach is designed for a single-user prototype, not a production multi-user database schema. The revision check prevents a stale browser tab silently overwriting newer state.

## Run locally

**Requirements:** Python 3.11 or later and a modern browser. No third-party Python dependencies are needed for the core planner.

1. Clone or download this repository and extract it.
2. Open a terminal in the repository root.
3. Start the server:

~~~bash
python server.py
~~~

On Windows, the Python launcher command **py server.py** also works if installed.

4. Visit [http://127.0.0.1:8000](http://127.0.0.1:8000).
5. The application creates a new local planner.db on first run with editable, fictional starter tasks. Change your preferences in Settings.

The app must be run locally; this repository is not a hosted service.

To change ports on Windows PowerShell:

~~~powershell
$env:PLANNER_PORT = "8001"
python server.py
~~~

## Planner Agent

Click **Planner Agent** in the bottom-right corner of the dashboard. Select a planning date, then try:

~~~text
Show schedule
Add Study SQL at 4 pm for 60 minutes
Move Job applications to tomorrow at 10 am
Complete Job applications
Cancel Technical learning
~~~

Exact commands work immediately without an AI model. The agent previews each proposed change, flags schedule overlaps and fixed commitments, and saves the proposal only when the user chooses **Apply changes**. Requests are intentionally limited to a three-day planning window and at most 20 actions.

### Enable optional local generative AI

1. Install [Ollama](https://ollama.com/download) and ensure the local service is running.
2. Download a locally supported model:

~~~bash
ollama pull llama3.2
~~~

3. Start the planner with the model configured in the same terminal.

Windows PowerShell:

~~~powershell
$env:OLLAMA_MODEL = "llama3.2"
python server.py
~~~

macOS/Linux:

~~~bash
OLLAMA_MODEL=llama3.2 python server.py
~~~

4. Send conversational requests such as:

> Fit a one-hour meeting into tomorrow's schedule, keep fixed commitments, and make time for interview preparation.

The backend calls Ollama's local generation endpoint and validates structured proposals before showing them to the user. The AI model cannot execute arbitrary code or write directly to the database. AI-generated advice can be incorrect, so review the proposed actions and warnings before confirming.

See [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs) for the API format. An LLM model download requires an internet connection, sufficient storage and compatible hardware.

## Repository structure

~~~text
.
├── server.py                 # HTTP API and SQLite persistence
├── planner_agent.py          # Command parsing, validation and local model inference
├── run_windows.bat           # Optional launch shortcut
├── public/
│   ├── index.html            # Dashboard shell
│   ├── app.js                # Planner, trackers, calendar, reminders and optimizer
│   ├── style.css             # Responsive dashboard styles
│   ├── agent.js              # Interactive planning chat and approvals
│   └── agent.css             # Chat styles and neutral CSS background
├── tests/
│   ├── api_test.py
│   ├── logic_test.js
│   ├── test_agent.py
│   ├── agent_logic_test.js
│   └── ui_test.py            # Optional browser integration test
├── README.md
└── .gitignore
~~~

## Tests

Run from the repository root:

~~~bash
python -m unittest discover -s tests -p "api_test.py"
python -m unittest discover -s tests -p "test_agent.py"
~~~

If Node.js is installed:

~~~bash
node tests/logic_test.js
node tests/agent_logic_test.js
~~~

The API, deterministic scheduling and agent-validation tests cover revision checks, recurrence, occurrence movement, completed tasks, workload optimization, proposal validation and conflict warnings. The local LLM path is tested with simulated responses. The optional browser integration test requires Playwright and a functional Chromium browser; use a separate fresh test database and test instance, not your personal data.

## Privacy and limitations

- This portfolio release contains no real schedules, application logs, private databases, API keys or personal image assets. Default tasks and targets are synthetic examples.
- Personal data stays in local SQLite and browser-local timer/notification state. Do not commit databases, backup JSON, credentials or private screenshots; a .gitignore file is included.
- Browser reminders are best-effort and require an active browser session and running local server. They cannot reliably notify during sleep or after browser closure.
- The agent acts on specific requests; it does not run independently in the background, execute job applications or change schedules without consent. Chat history is session-only.
- The server binds to loopback and is not designed for public exposure or multi-user hosting; authentication and production security controls are not included.
- Optional local AI execution is hardware-dependent.

## Future improvements

Potential extensions include independently scheduled desktop notifications, normalized relational tables, authentication, secure multi-device synchronization, calendar integrations and production-grade deployment.
