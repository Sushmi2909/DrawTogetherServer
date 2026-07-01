const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { WebSocketServer } = require('ws');
const fs = require('fs');
const path = require('path');
const http = require('http');

const PORT = process.env.PORT || 8080;
const JWT_SECRET = process.env.JWT_SECRET || 'drawtogether-secret-key-change-in-production';
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || '*';

const DATA_DIR = path.join(__dirname, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const DRAWINGS_DIR = path.join(DATA_DIR, 'drawings');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(DRAWINGS_DIR)) fs.mkdirSync(DRAWINGS_DIR, { recursive: true });
if (!fs.existsSync(USERS_FILE)) fs.writeFileSync(USERS_FILE, '[]');

function readUsers() {
  try { return JSON.parse(fs.readFileSync(USERS_FILE, 'utf8')); }
  catch { return []; }
}

function writeUsers(users) {
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
}

function readDrawings() {
  try {
    const files = fs.readdirSync(DRAWINGS_DIR);
    return files.map(f => JSON.parse(fs.readFileSync(path.join(DRAWINGS_DIR, f), 'utf8')));
  }
  catch { return []; }
}

function readDrawing(id) {
  const file = path.join(DRAWINGS_DIR, `${id}.json`);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeDrawing(drawing) {
  fs.writeFileSync(path.join(DRAWINGS_DIR, `${drawing.id}.json`), JSON.stringify(drawing, null, 2));
}

function deleteDrawing(id) {
  const file = path.join(DRAWINGS_DIR, `${id}.json`);
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

function authMiddleware(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });
  try {
    req.user = jwt.verify(auth.split(' ')[1], JWT_SECRET);
    next();
  } catch { res.status(401).json({ error: 'Invalid token' }); }
}

const app = express();
app.use(cors({ origin: CLIENT_ORIGIN === '*' ? '*' : CLIENT_ORIGIN.split(',') }));
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.post('/api/register', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  const users = readUsers();
  if (users.find(u => u.email === email)) return res.status(409).json({ error: 'Email already registered' });
  const hash = await bcrypt.hash(password, 10);
  const user = { id: uuidv4(), email, password: hash, createdAt: new Date().toISOString() };
  users.push(user);
  writeUsers(users);
  const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: { id: user.id, email: user.email } });
});

app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  const users = readUsers();
  const user = users.find(u => u.email === email);
  if (!user || !(await bcrypt.compare(password, user.password))) return res.status(401).json({ error: 'Invalid credentials' });
  const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: { id: user.id, email: user.email } });
});

app.get('/api/drawings', authMiddleware, (req, res) => {
  const all = readDrawings();
  const userDrawings = all
    .filter(d => d.userId === req.user.id)
    .map(d => ({ id: d.id, title: d.title, createdAt: d.createdAt, updatedAt: d.updatedAt, thumbnail: d.thumbnail, room: d.room, starred: d.starred || false }))
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  res.json(userDrawings);
});

app.get('/api/drawings/:id', authMiddleware, (req, res) => {
  const drawing = readDrawing(req.params.id);
  if (!drawing) return res.status(404).json({ error: 'Not found' });
  if (drawing.userId !== req.user.id) return res.status(403).json({ error: 'Forbidden' });
  res.json(drawing);
});

app.post('/api/drawings', authMiddleware, (req, res) => {
  const { title, strokes, thumbnail, room, starred } = req.body;
  const now = new Date().toISOString();
  const drawing = {
    id: uuidv4(),
    userId: req.user.id,
    title: title || 'Untitled',
    strokes: strokes || [],
    thumbnail: thumbnail || null,
    room: room || '',
    starred: starred || false,
    createdAt: now,
    updatedAt: now,
  };
  writeDrawing(drawing);
  res.json(drawing);
});

app.put('/api/drawings/:id', authMiddleware, (req, res) => {
  const drawing = readDrawing(req.params.id);
  if (!drawing) return res.status(404).json({ error: 'Not found' });
  if (drawing.userId !== req.user.id) return res.status(403).json({ error: 'Forbidden' });
  const { title, strokes, thumbnail, room, starred } = req.body;
  if (title !== undefined) drawing.title = title;
  if (strokes !== undefined) drawing.strokes = strokes;
  if (thumbnail !== undefined) drawing.thumbnail = thumbnail;
  if (room !== undefined) drawing.room = room;
  if (starred !== undefined) drawing.starred = starred;
  drawing.updatedAt = new Date().toISOString();
  writeDrawing(drawing);
  res.json(drawing);
});

app.delete('/api/drawings/:id', authMiddleware, (req, res) => {
  const drawing = readDrawing(req.params.id);
  if (!drawing) return res.status(404).json({ error: 'Not found' });
  if (drawing.userId !== req.user.id) return res.status(403).json({ error: 'Forbidden' });
  deleteDrawing(req.params.id);
  res.json({ ok: true });
});

const activeRooms = new Map();

function randomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

app.post('/api/rooms', authMiddleware, (req, res) => {
  const { name } = req.body;
  const code = randomCode();
  const room = { code, name: name || code, userId: req.user.id, createdAt: new Date().toISOString() };
  activeRooms.set(code, room);
  res.json(room);
});

app.post('/api/rooms/join', authMiddleware, (req, res) => {
  const { code } = req.body;
  if (!code || !code.trim()) return res.status(400).json({ error: 'Room code required' });
  const room = activeRooms.get(code.trim().toUpperCase());
  if (!room) return res.status(404).json({ error: 'Room not found' });
  res.json(room);
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

const rooms = new Map();

wss.on('connection', (ws) => {
  let currentRoom = null;
  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data);
      if (msg.type === 'join') {
        currentRoom = msg.room;
        if (!rooms.has(currentRoom)) rooms.set(currentRoom, new Set());
        rooms.get(currentRoom).add(ws);
        return;
      }
      if (!currentRoom) return;
      const room = rooms.get(currentRoom);
      if (!room) return;
      room.forEach((client) => {
        if (client !== ws && client.readyState === 1) client.send(data.toString());
      });
    } catch {}
  });
  ws.on('close', () => {
    if (currentRoom && rooms.has(currentRoom)) {
      rooms.get(currentRoom).delete(ws);
      if (rooms.get(currentRoom).size === 0) rooms.delete(currentRoom);
    }
  });
});

server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log(`WebSocket on ws://localhost:${PORT}`);
});
