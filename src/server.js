require('dotenv').config();
const { createApp } = require('./app');

const app = createApp();
const port = Number.parseInt(process.env.PORT || '3000', 10);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be a valid TCP port.');
}

app.listen(port, () => {
  // Deliberately excludes request data and secrets.
  console.log(`Cookies Artesanais listening on port ${port}`);
});
