const express = require('express');
const cors = require('cors');
const session = require('express-session');
const pgSession = require('connect-pg-simple')(session);
require('dotenv').config();

const { pool } = require('./db/postgres');
const { requireAuth } = require('./middleware/auth');

const pingRouter = require('./routes/ping');
const authRouter = require('./routes/auth');
const usersRouter = require('./routes/users');
const uploadRouter = require('./routes/upload');
const briefRouter = require('./routes/brief');
const trackingRouter = require('./routes/tracking');
const settingsRouter = require('./routes/settings');

const { migrate } = require('./db/migrate');

const app = express();
const PORT = process.env.PORT || 3003;

// Trust proxy in production (Railway) so secure cookies work behind HTTPS
if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

app.use(cors({
  origin: process.env.CLIENT_URL || 'http://localhost:5173',
  credentials: true,
}));
app.use(express.json({ limit: '40mb' }));

// Session middleware — stored in PostgreSQL
app.use(session({
  store: new pgSession({
    pool,
    tableName: 'session',
    createTableIfMissing: true,
  }),
  secret: process.env.SESSION_SECRET || 'vela-dev-secret-change-in-production',
  resave: false,
  saveUninitialized: false,
  name: 'vela.sid',
  cookie: {
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
  },
}));

app.get('/api/health', (req, res) => {
  res.json({ status: 'Vela is running', version: '0.1.0' });
});

// Public routes (no auth required)
app.use('/api/users', usersRouter);

// Protected routes (require login)
app.use('/api/ping', requireAuth, pingRouter);
app.use('/api/auth', requireAuth, authRouter);
app.use('/api/upload', requireAuth, uploadRouter);
app.use('/api/brief', requireAuth, briefRouter);
app.use('/api/tracking', requireAuth, trackingRouter);
app.use('/api/settings', requireAuth, settingsRouter);

// Catch-all for unmatched /api routes — helps debug 404s
app.all('/api/{*path}', (req, res) => {
  console.warn('[404]', req.method, req.originalUrl);
  res.status(404).json({ error: 'Not found', method: req.method, path: req.originalUrl });
});

(async () => {
  await migrate();
  app.listen(PORT, () => {
    console.log(`Vela server running on http://localhost:${PORT}`);
  });
})();

// Prevent silent crashes in dev
process.on('unhandledRejection', (err) => {
  console.error('Unhandled rejection:', err);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err);
  process.exit(1);
});
