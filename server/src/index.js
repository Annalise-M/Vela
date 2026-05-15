const express = require('express');
const cors = require('cors');
require('dotenv').config();

const pingRouter = require('./routes/ping');
const authRouter = require('./routes/auth');
const uploadRouter = require('./routes/upload');
const briefRouter = require('./routes/brief');
const trackingRouter = require('./routes/tracking');
const settingsRouter = require('./routes/settings');

const { migrate } = require('./db/migrate');

const app = express();
const PORT = process.env.PORT || 3003;

app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' }));
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'Vela is running', version: '0.1.0' });
});

app.use('/api/ping', pingRouter);
app.use('/api/auth', authRouter);
app.use('/api/upload', uploadRouter);
app.use('/api/brief', briefRouter);
app.use('/api/tracking', trackingRouter);
app.use('/api/settings', settingsRouter);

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
