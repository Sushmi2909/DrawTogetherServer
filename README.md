# DrawTogether Server

Backend server for the DrawTogether real-time multiplayer drawing app.

## API Endpoints

### Auth
| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/register` | Register with email + password |
| POST | `/api/login` | Login, returns JWT token |

### Drawings
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/drawings` | List user's drawings |
| GET | `/api/drawings/:id` | Get a single drawing |
| POST | `/api/drawings` | Create a new drawing |
| PUT | `/api/drawings/:id` | Update a drawing |
| DELETE | `/api/drawings/:id` | Delete a drawing |

### Rooms
| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/rooms` | Create a room (returns 6-char code) |
| POST | `/api/rooms/join` | Join a room by code |

### WebSocket
- Connect to `ws://host:8080`
- Send `{ "type": "join", "room": "CODE" }` to join
- Strokes are broadcast to all other clients in the same room

## Data Storage

- Users stored in `data/users.json`
- Each drawing stored as `data/drawings/{uuid}.json`
- No database required — pure JSON file storage

## Deployment

Designed for Render.com — see `render.yaml` for configuration.

```bash
node server.js
```

Runs on port 8080 by default (set `PORT` env var to override).
