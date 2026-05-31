const express = require('express');
const router = express.Router();
const db = require('./database');
const TimeSeriesDB = require('./timeseries_db');
const SPCAnalyzer = require('./spc_analyzer');
const AnomalyDetector = require('./anomaly_detector');
const path = require('path');

const tsDb = new TimeSeriesDB(path.join(__dirname, 'timeseries.db'));
const spcAnalyzer = new SPCAnalyzer();
const anomalyDetector = new AnomalyDetector({ gridSize: 100 });

router.post('/params', async (req, res) => {
  try {
    const { name, pressure, rotation_speed, k_factor, slurry_concentration, chemical_ratio } = req.body;
    if (!name || pressure === undefined || rotation_speed === undefined || k_factor === undefined) {
      return res.status(400).json({ error: '缺少必要参数' });
    }
    const id = await db.saveProcessParams(name, pressure, rotation_speed, k_factor);
    res.json({ id, name, pressure, rotation_speed, k_factor });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/params', async (req, res) => {
  try {
    const params = await db.getProcessParams();
    res.json(params);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/snapshots', async (req, res) => {
  try {
    const { 
      params_id, timestamp, height_map, avg_height, max_height, min_height, 
      uniformity, height_range, center_profile, radial_profile, height_histogram, pad_wear_factor,
      total_mrr, mechanical_mrr, chemical_mrr, pressure_distribution, mrr_distribution,
      avg_density, pad_roughness
    } = req.body;
    
    if (params_id === undefined || timestamp === undefined || !height_map) {
      return res.status(400).json({ error: '缺少必要参数' });
    }

    const heightMap2D = [];
    const gridSize = 100;
    for (let i = 0; i < gridSize; i++) {
      heightMap2D[i] = [];
      for (let j = 0; j < gridSize; j++) {
        heightMap2D[i][j] = height_map[i * gridSize + j] || 0;
      }
    }

    const anomalyResult = anomalyDetector.analyze(heightMap2D);

    const morphologyId = await tsDb.insertMorphologySnapshot({
      params_id,
      timestamp,
      avg_height,
      height_range: height_range || (max_height - min_height),
      uniformity,
      total_mrr: total_mrr || 0,
      mechanical_mrr: mechanical_mrr || 0,
      chemical_mrr: chemical_mrr || 0,
      pad_wear: pad_wear_factor || 1.0,
      pad_roughness: pad_roughness || 1.0,
      avg_density: avg_density || 0,
      height_map: heightMap2D,
      pressure_distribution,
      mrr_distribution,
      anomaly_mask: anomalyResult.anomalyMask,
      spc_data: {
        anomalies: anomalyResult.summary,
        regions: anomalyResult.regions.map(r => ({
          centerX: r.centerX,
          centerY: r.centerY,
          size: r.size,
          maxSeverity: r.maxSeverity,
          type: r.type
        }))
      }
    });

    if (anomalyResult.regions.length > 0) {
      for (const region of anomalyResult.regions) {
        await tsDb.insertAnomalyEvent({
          morphology_id: morphologyId,
          anomaly_type: region.type,
          severity: region.maxSeverity,
          location_x: region.centerX,
          location_y: region.centerY,
          region_size: region.size,
          description: `Region of ${region.size} points with max severity ${region.maxSeverity.toFixed(2)}`
        });
      }
    }

    await tsDb.insertTimeSeries('mrr', total_mrr || 0, timestamp, { params_id });
    await tsDb.insertTimeSeries('height_range', height_range || (max_height - min_height), timestamp, { params_id });
    await tsDb.insertTimeSeries('uniformity', uniformity || 0, timestamp, { params_id });

    res.json({ 
      id: morphologyId, 
      params_id, 
      timestamp,
      anomalyCount: anomalyResult.summary.totalAnomalies,
      regionCount: anomalyResult.summary.regionCount,
      hasCritical: anomalyResult.summary.hasCritical
    });
  } catch (err) {
    console.error('Snapshot error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.get('/snapshots/:paramsId', async (req, res) => {
  try {
    const paramsId = parseInt(req.params.paramsId);
    const { limit = 10 } = req.query;
    const snapshots = await tsDb.queryMorphology(paramsId, null, null, parseInt(limit));
    res.json(snapshots);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/timeseries/:seriesName', async (req, res) => {
  try {
    const { seriesName } = req.params;
    const { startTime, endTime, paramsId } = req.query;
    
    let data = await tsDb.queryTimeSeries(
      seriesName, 
      startTime ? parseInt(startTime) : null, 
      endTime ? parseInt(endTime) : null
    );
    
    if (paramsId) {
      data = data.filter(d => {
        if (d.metadata) {
          const meta = JSON.parse(d.metadata);
          return meta.params_id === parseInt(paramsId);
        }
        return true;
      });
    }
    
    res.json({ seriesName, data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/timeseries/:seriesName/stats', async (req, res) => {
  try {
    const { seriesName } = req.params;
    const { startTime, endTime } = req.query;
    
    const stats = await tsDb.getStatistics(
      seriesName,
      startTime ? parseInt(startTime) : null,
      endTime ? parseInt(endTime) : null
    );
    
    res.json({ seriesName, stats });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/spc/analyze', async (req, res) => {
  try {
    const { metricName, data, specLimits } = req.body;
    
    if (!metricName || !data) {
      return res.status(400).json({ error: '缺少必要参数' });
    }

    const limits = spcAnalyzer.calculateControlLimits(data, metricName);
    const results = data.map((value, i) => 
      spcAnalyzer.checkPoint(value, metricName, Date.now() + i)
    );

    let capabilityAnalysis = null;
    if (specLimits) {
      capabilityAnalysis = spcAnalyzer.analyzeProcessCapability(
        data.map(d => typeof d === 'number' ? d : d.value),
        specLimits
      );
    }

    const violations = results.filter(r => r.violations.length > 0);

    res.json({
      metricName,
      controlLimits: limits,
      results: results.map(r => ({
        value: r.value,
        status: r.status,
        violations: r.violations
      })),
      violationCount: violations.length,
      criticalCount: results.filter(r => r.status === 'critical').length,
      warningCount: results.filter(r => r.status === 'warning').length,
      capabilityAnalysis
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/spc/limits/:metricName', async (req, res) => {
  try {
    const { metricName } = req.params;
    const limits = await tsDb.getSPCControlLimits(metricName);
    res.json({ metricName, limits });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/anomaly/detect', async (req, res) => {
  try {
    const { height_map } = req.body;
    
    if (!height_map) {
      return res.status(400).json({ error: '缺少高度图数据' });
    }

    const heightMap2D = [];
    const gridSize = 100;
    for (let i = 0; i < gridSize; i++) {
      heightMap2D[i] = [];
      for (let j = 0; j < gridSize; j++) {
        heightMap2D[i][j] = height_map[i * gridSize + j] || 0;
      }
    }

    const result = anomalyDetector.analyze(heightMap2D);

    res.json({
      summary: result.summary,
      regions: result.regions.map(r => ({
        centerX: r.centerX,
        centerY: r.centerY,
        size: r.size,
        avgValue: r.avgValue,
        maxSeverity: r.maxSeverity,
        type: r.type,
        pointCount: r.points.length
      })),
      globalStats: result.globalStats,
      anomalyMask: result.anomalyMask
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/anomalies', async (req, res) => {
  try {
    const { startTime, endTime, severity } = req.query;
    
    const anomalies = await tsDb.queryAnomalies(
      startTime ? parseInt(startTime) : null,
      endTime ? parseInt(endTime) : null,
      severity ? parseFloat(severity) : null
    );
    
    res.json({ anomalies, count: anomalies.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/dashboard/summary', async (req, res) => {
  try {
    const { paramsId } = req.query;
    
    const stats = await tsDb.getStatistics('mrr', null, null);
    const heightRangeStats = await tsDb.getStatistics('height_range', null, null);
    const uniformityStats = await tsDb.getStatistics('uniformity', null, null);
    
    const recentSnapshots = await tsDb.queryMorphology(
      paramsId ? parseInt(paramsId) : null,
      null,
      null,
      5
    );

    const recentAnomalies = await tsDb.queryAnomalies(
      Date.now() - 3600000,
      null,
      0.5
    );

    res.json({
      mrrStats: stats,
      heightRangeStats,
      uniformityStats,
      recentSnapshots: recentSnapshots.map(s => ({
        id: s.id,
        timestamp: s.timestamp,
        avg_height: s.avg_height,
        height_range: s.height_range,
        uniformity: s.uniformity,
        total_mrr: s.total_mrr
      })),
      recentAnomalies: recentAnomalies.slice(0, 10),
      systemStatus: {
        anomalyDetector: 'active',
        spcMonitor: 'active',
        timeseriesDB: 'connected',
        lastUpdate: Date.now()
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
