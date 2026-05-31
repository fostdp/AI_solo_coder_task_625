const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.join(__dirname, 'data', 'cmp.db');
const db = new sqlite3.Database(dbPath);

function initDatabase() {
  return new Promise((resolve, reject) => {
    db.serialize(() => {
      db.run(`
        CREATE TABLE IF NOT EXISTS process_params (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          pressure REAL NOT NULL,
          rotation_speed REAL NOT NULL,
          k_factor REAL NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `, (err) => {
        if (err) reject(err);
      });

      db.run(`
        CREATE TABLE IF NOT EXISTS morphology_snapshots (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          params_id INTEGER,
          timestamp REAL NOT NULL,
          height_map TEXT NOT NULL,
          avg_height REAL NOT NULL,
          max_height REAL NOT NULL,
          min_height REAL NOT NULL,
          uniformity REAL NOT NULL,
          height_range REAL NOT NULL DEFAULT 0,
          center_profile TEXT,
          radial_profile TEXT,
          height_histogram TEXT,
          pad_wear_factor REAL NOT NULL DEFAULT 1.0,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (params_id) REFERENCES process_params(id)
        )
      `, (err) => {
        if (err) {
          console.log('Table may already exist, attempting to add columns...');
          db.run(`ALTER TABLE morphology_snapshots ADD COLUMN height_range REAL NOT NULL DEFAULT 0`, () => {});
          db.run(`ALTER TABLE morphology_snapshots ADD COLUMN center_profile TEXT`, () => {});
          db.run(`ALTER TABLE morphology_snapshots ADD COLUMN radial_profile TEXT`, () => {});
          db.run(`ALTER TABLE morphology_snapshots ADD COLUMN height_histogram TEXT`, () => {});
          db.run(`ALTER TABLE morphology_snapshots ADD COLUMN pad_wear_factor REAL NOT NULL DEFAULT 1.0`, () => {});
          resolve();
        } else {
          resolve();
        }
      });
    });
  });
}

function saveProcessParams(name, pressure, rotationSpeed, kFactor) {
  return new Promise((resolve, reject) => {
    const stmt = db.prepare(`
      INSERT INTO process_params (name, pressure, rotation_speed, k_factor)
      VALUES (?, ?, ?, ?)
    `);
    stmt.run(name, pressure, rotationSpeed, kFactor, function(err) {
      if (err) reject(err);
      else resolve(this.lastID);
    });
    stmt.finalize();
  });
}

function getProcessParams() {
  return new Promise((resolve, reject) => {
    db.all(`
      SELECT * FROM process_params ORDER BY created_at DESC LIMIT 50
    `, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

function saveMorphologySnapshot(paramsId, timestamp, heightMap, avgHeight, maxHeight, minHeight, uniformity, heightRange, centerProfile, radialProfile, heightHistogram, padWearFactor) {
  return new Promise((resolve, reject) => {
    const stmt = db.prepare(`
      INSERT INTO morphology_snapshots (
        params_id, timestamp, height_map, avg_height, max_height, min_height, 
        uniformity, height_range, center_profile, radial_profile, height_histogram, pad_wear_factor
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      paramsId,
      timestamp,
      JSON.stringify(heightMap),
      avgHeight,
      maxHeight,
      minHeight,
      uniformity,
      heightRange,
      JSON.stringify(centerProfile),
      JSON.stringify(radialProfile),
      JSON.stringify(heightHistogram),
      padWearFactor,
      function(err) {
        if (err) reject(err);
        else resolve(this.lastID);
      }
    );
    stmt.finalize();
  });
}

function getMorphologySnapshots(paramsId) {
  return new Promise((resolve, reject) => {
    db.all(`
      SELECT * FROM morphology_snapshots 
      WHERE params_id = ? 
      ORDER BY timestamp ASC
    `, [paramsId], (err, rows) => {
      if (err) reject(err);
      else {
        const parsed = rows.map(s => ({
          ...s,
          height_map: s.height_map ? JSON.parse(s.height_map) : null,
          center_profile: s.center_profile ? JSON.parse(s.center_profile) : null,
          radial_profile: s.radial_profile ? JSON.parse(s.radial_profile) : null,
          height_histogram: s.height_histogram ? JSON.parse(s.height_histogram) : null
        }));
        resolve(parsed);
      }
    });
  });
}

module.exports = {
  initDatabase,
  saveProcessParams,
  getProcessParams,
  saveMorphologySnapshot,
  getMorphologySnapshots
};
