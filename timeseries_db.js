const sqlite3 = require('sqlite3').verbose();
const path = require('path');

class TimeSeriesDB {
  constructor(dbPath) {
    this.db = new sqlite3.Database(dbPath || path.join(__dirname, 'timeseries.db'));
    this.initTables();
  }

  initTables() {
    this.db.serialize(() => {
      this.db.run(`
        CREATE TABLE IF NOT EXISTS time_series_data (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          series_name TEXT NOT NULL,
          timestamp REAL NOT NULL,
          value REAL NOT NULL,
          metadata TEXT,
          created_at REAL DEFAULT (julianday('now') * 86400000.0)
        )
      `);

      this.db.run(`
        CREATE INDEX IF NOT EXISTS idx_series_timestamp 
        ON time_series_data(series_name, timestamp)
      `);

      this.db.run(`
        CREATE TABLE IF NOT EXISTS morphology_series (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          params_id INTEGER,
          timestamp REAL NOT NULL,
          avg_height REAL,
          height_range REAL,
          uniformity REAL,
          total_mrr REAL,
          mechanical_mrr REAL,
          chemical_mrr REAL,
          pad_wear REAL,
          pad_roughness REAL,
          avg_density REAL,
          height_map TEXT,
          pressure_distribution TEXT,
          mrr_distribution TEXT,
          anomaly_mask TEXT,
          spc_data TEXT,
          FOREIGN KEY (params_id) REFERENCES process_params(id)
        )
      `);

      this.db.run(`
        CREATE INDEX IF NOT EXISTS idx_morphology_timestamp 
        ON morphology_series(params_id, timestamp)
      `);

      this.db.run(`
        CREATE TABLE IF NOT EXISTS spc_control_limits (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          metric_name TEXT UNIQUE NOT NULL,
          ucl REAL NOT NULL,
          lcl REAL NOT NULL,
          target REAL NOT NULL,
          avg_range REAL,
          sample_size INTEGER DEFAULT 5,
          last_updated REAL DEFAULT (julianday('now') * 86400000.0)
        )
      `);

      this.db.run(`
        CREATE TABLE IF NOT EXISTS anomaly_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          morphology_id INTEGER,
          anomaly_type TEXT NOT NULL,
          severity REAL NOT NULL,
          location_x INTEGER,
          location_y INTEGER,
          region_size INTEGER,
          description TEXT,
          timestamp REAL DEFAULT (julianday('now') * 86400000.0),
          FOREIGN KEY (morphology_id) REFERENCES morphology_series(id)
        )
      `);

      this.db.run(`
        CREATE INDEX IF NOT EXISTS idx_anomaly_timestamp 
        ON anomaly_events(timestamp)
      `);
    });
  }

  insertTimeSeries(seriesName, value, timestamp, metadata) {
    return new Promise((resolve, reject) => {
      const ts = timestamp || Date.now();
      const meta = metadata ? JSON.stringify(metadata) : null;
      
      this.db.run(
        'INSERT INTO time_series_data (series_name, timestamp, value, metadata) VALUES (?, ?, ?, ?)',
        [seriesName, ts, value, meta],
        function(err) {
          if (err) reject(err);
          else resolve(this.lastID);
        }
      );
    });
  }

  queryTimeSeries(seriesName, startTime, endTime, aggregation) {
    return new Promise((resolve, reject) => {
      let query = 'SELECT timestamp, value, metadata FROM time_series_data WHERE series_name = ?';
      const params = [seriesName];

      if (startTime) {
        query += ' AND timestamp >= ?';
        params.push(startTime);
      }
      if (endTime) {
        query += ' AND timestamp <= ?';
        params.push(endTime);
      }
      query += ' ORDER BY timestamp ASC';

      this.db.all(query, params, (err, rows) => {
        if (err) {
          reject(err);
          return;
        }

        if (aggregation && rows.length > 0) {
          rows = this.aggregateData(rows, aggregation);
        }

        resolve(rows);
      });
    });
  }

  aggregateData(data, aggregation) {
    if (data.length === 0) return data;

    const timeSpan = data[data.length - 1].timestamp - data[0].timestamp;
    const bucketSize = timeSpan / aggregation.buckets;
    
    const buckets = [];
    for (let i = 0; i < aggregation.buckets; i++) {
      buckets.push([]);
    }

    data.forEach(point => {
      const bucketIndex = Math.min(
        Math.floor((point.timestamp - data[0].timestamp) / bucketSize),
        aggregation.buckets - 1
      );
      buckets[bucketIndex].push(point);
    });

    return buckets
      .filter(bucket => bucket.length > 0)
      .map(bucket => {
        const values = bucket.map(p => p.value);
        const avgValue = values.reduce((a, b) => a + b, 0) / values.length;
        
        return {
          timestamp: bucket[Math.floor(bucket.length / 2)].timestamp,
          value: avgValue,
          min: Math.min(...values),
          max: Math.max(...values),
          count: bucket.length
        };
      });
  }

  insertMorphologySnapshot(data) {
    return new Promise((resolve, reject) => {
      const {
        params_id,
        timestamp,
        avg_height,
        height_range,
        uniformity,
        total_mrr,
        mechanical_mrr,
        chemical_mrr,
        pad_wear,
        pad_roughness,
        avg_density,
        height_map,
        pressure_distribution,
        mrr_distribution,
        anomaly_mask,
        spc_data
      } = data;

      this.db.run(
        `INSERT INTO morphology_series 
         (params_id, timestamp, avg_height, height_range, uniformity, 
          total_mrr, mechanical_mrr, chemical_mrr, pad_wear, pad_roughness, 
          avg_density, height_map, pressure_distribution, mrr_distribution, 
          anomaly_mask, spc_data) 
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          params_id || null,
          timestamp || Date.now(),
          avg_height,
          height_range,
          uniformity,
          total_mrr,
          mechanical_mrr,
          chemical_mrr,
          pad_wear,
          pad_roughness,
          avg_density,
          height_map ? JSON.stringify(height_map) : null,
          pressure_distribution ? JSON.stringify(pressure_distribution) : null,
          mrr_distribution ? JSON.stringify(mrr_distribution) : null,
          anomaly_mask ? JSON.stringify(anomaly_mask) : null,
          spc_data ? JSON.stringify(spc_data) : null
        ],
        function(err) {
          if (err) reject(err);
          else resolve(this.lastID);
        }
      );
    });
  }

  queryMorphology(paramsId, startTime, endTime, limit) {
    return new Promise((resolve, reject) => {
      let query = 'SELECT * FROM morphology_series WHERE 1=1';
      const params = [];

      if (paramsId) {
        query += ' AND params_id = ?';
        params.push(paramsId);
      }
      if (startTime) {
        query += ' AND timestamp >= ?';
        params.push(startTime);
      }
      if (endTime) {
        query += ' AND timestamp <= ?';
        params.push(endTime);
      }
      query += ' ORDER BY timestamp DESC';
      
      if (limit) {
        query += ' LIMIT ?';
        params.push(limit);
      }

      this.db.all(query, params, (err, rows) => {
        if (err) {
          reject(err);
          return;
        }

        rows.forEach(row => {
          if (row.height_map) row.height_map = JSON.parse(row.height_map);
          if (row.pressure_distribution) row.pressure_distribution = JSON.parse(row.pressure_distribution);
          if (row.mrr_distribution) row.mrr_distribution = JSON.parse(row.mrr_distribution);
          if (row.anomaly_mask) row.anomaly_mask = JSON.parse(row.anomaly_mask);
          if (row.spc_data) row.spc_data = JSON.parse(row.spc_data);
        });

        resolve(rows);
      });
    });
  }

  updateSPCControlLimits(metricName, ucl, lcl, target, avgRange, sampleSize) {
    return new Promise((resolve, reject) => {
      this.db.run(
        `INSERT OR REPLACE INTO spc_control_limits 
         (metric_name, ucl, lcl, target, avg_range, sample_size, last_updated) 
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [metricName, ucl, lcl, target, avgRange || null, sampleSize || 5, Date.now()],
        function(err) {
          if (err) reject(err);
          else resolve(this.lastID);
        }
      );
    });
  }

  getSPCControlLimits(metricName) {
    return new Promise((resolve, reject) => {
      this.db.get(
        'SELECT * FROM spc_control_limits WHERE metric_name = ?',
        [metricName],
        (err, row) => {
          if (err) reject(err);
          else resolve(row);
        }
      );
    });
  }

  insertAnomalyEvent(anomaly) {
    return new Promise((resolve, reject) => {
      const {
        morphology_id,
        anomaly_type,
        severity,
        location_x,
        location_y,
        region_size,
        description
      } = anomaly;

      this.db.run(
        `INSERT INTO anomaly_events 
         (morphology_id, anomaly_type, severity, location_x, location_y, region_size, description) 
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          morphology_id || null,
          anomaly_type,
          severity,
          location_x || null,
          location_y || null,
          region_size || null,
          description || ''
        ],
        function(err) {
          if (err) reject(err);
          else resolve(this.lastID);
        }
      );
    });
  }

  queryAnomalies(startTime, endTime, severityThreshold) {
    return new Promise((resolve, reject) => {
      let query = 'SELECT * FROM anomaly_events WHERE 1=1';
      const params = [];

      if (startTime) {
        query += ' AND timestamp >= ?';
        params.push(startTime);
      }
      if (endTime) {
        query += ' AND timestamp <= ?';
        params.push(endTime);
      }
      if (severityThreshold) {
        query += ' AND severity >= ?';
        params.push(severityThreshold);
      }
      query += ' ORDER BY timestamp DESC';

      this.db.all(query, params, (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  }

  getStatistics(seriesName, startTime, endTime) {
    return new Promise((resolve, reject) => {
      let query = `
        SELECT 
          COUNT(*) as count,
          AVG(value) as mean,
          MIN(value) as min,
          MAX(value) as max,
          AVG(value * value) - AVG(value) * AVG(value) as variance
        FROM time_series_data 
        WHERE series_name = ?
      `;
      const params = [seriesName];

      if (startTime) {
        query += ' AND timestamp >= ?';
        params.push(startTime);
      }
      if (endTime) {
        query += ' AND timestamp <= ?';
        params.push(endTime);
      }

      this.db.get(query, params, (err, row) => {
        if (err) {
          reject(err);
          return;
        }

        if (row) {
          row.stdDev = Math.sqrt(Math.max(0, row.variance || 0));
          row.cv = row.mean ? (row.stdDev / row.mean) * 100 : 0;
        }

        resolve(row);
      });
    });
  }

  close() {
    return new Promise((resolve, reject) => {
      this.db.close(err => {
        if (err) reject(err);
        else resolve();
      });
    });
  }
}

module.exports = TimeSeriesDB;
