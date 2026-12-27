const fs = require('node:fs');
const path = require('node:path');
fs.mkdirSync(path.join(__dirname,'artifacts'),{recursive:true});
try {
  module.exports = require('playwright');
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND' || !error.message.includes("'playwright'")) throw error;
  // Reuse the existing local workspace installation when dependencies are not installed here.
  module.exports = require('../Pixel World Engine/node_modules/playwright');
}
