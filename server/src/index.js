const express = require('express');
const cors = require('cors');
require('dotenv').config();

const pingRouter = require('./routes/ping');
const authRouter = require('./routes/auth');
const shopRouter = require('./routes/shop');
const uploadRouter = require('./routes/upload');
const briefRouter = require('./routes/brief');
const trackingRouter = require('./routes/tracking');
const settingsRouter = require('./routes/settings');

const app = express();
const PORT = process.env.PORT || 3003;

app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' }));
app.use(express.json());

app.get('/health', (req, res) => {
  res.json({ status: 'Vela is running', version: '0.1.0' });
});

app.use('/ping', pingRouter);
app.use('/auth', authRouter);
app.use('/shop', shopRouter);
app.use('/upload', uploadRouter);
app.use('/brief', briefRouter);
app.use('/tracking', trackingRouter);
app.use('/settings', settingsRouter);

app.listen(PORT, () => {
  console.log(`Vela server running on http://localhost:${PORT}`);
});
