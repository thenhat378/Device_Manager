// Vercel Serverless Function entrypoint (CommonJS to work cleanly under root "type": "module").
// Loads the Express app bundled into api/_server.cjs by `npm run build:vercel`.
const serverModule = require('./_server.cjs');

module.exports = serverModule.app || serverModule.default || serverModule;
