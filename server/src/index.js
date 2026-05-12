const express = require('express');
const cors = require('cors');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3003;

app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' }));
app.use(express.json());

app.get('/health', (req, res) => {
  res.json({ status: 'Vela is running', version: '0.1.0' });
});

app.listen(PORT, () => {
  console.log(`Vela server running on http://localhost:${PORT}`);
});
