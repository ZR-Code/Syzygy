// The "database": one JSON file.
const fs = require('node:fs');
const path = require('node:path');

const file = process.env.DATA_FILE || path.join(__dirname, 'data.json');

function load() {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return { users: {} };
  }
}

function save(data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

module.exports = { load, save };
