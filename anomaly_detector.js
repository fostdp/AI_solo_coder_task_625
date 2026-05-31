class AnomalyDetector {
  constructor(options = {}) {
    this.gridSize = options.gridSize || 100;
    this.sigmaThreshold = options.sigmaThreshold || 3;
    this.minRegionSize = options.minRegionSize || 9;
    this.neighborhoodSize = options.neighborhoodSize || 5;
    this.temporalWindow = options.temporalWindow || 10;
    this.historySnapshots = [];
  }

  calculateStatistics(heightMap) {
    let sum = 0;
    let count = 0;
    let maxH = -Infinity;
    let minH = Infinity;
    const validPoints = [];

    for (let i = 0; i < this.gridSize; i++) {
      for (let j = 0; j < this.gridSize; j++) {
        if (heightMap[i] && heightMap[i][j] > 0) {
          const val = heightMap[i][j];
          sum += val;
          count++;
          maxH = Math.max(maxH, val);
          minH = Math.min(minH, val);
          validPoints.push({ i, j, val });
        }
      }
    }

    const mean = count > 0 ? sum / count : 0;
    let variance = 0;
    validPoints.forEach(p => {
      variance += Math.pow(p.val - mean, 2);
    });
    variance = count > 1 ? variance / (count - 1) : 0;
    const stdDev = Math.sqrt(variance);

    return { mean, stdDev, maxH, minH, count, validPoints };
  }

  detectGlobalAnomalies(heightMap) {
    const stats = this.calculateStatistics(heightMap);
    const threshold = this.sigmaThreshold * stats.stdDev;
    const anomalies = [];

    for (let i = 0; i < this.gridSize; i++) {
      for (let j = 0; j < this.gridSize; j++) {
        if (heightMap[i] && heightMap[i][j] > 0) {
          const deviation = heightMap[i][j] - stats.mean;
          
          if (Math.abs(deviation) > threshold) {
            anomalies.push({
              x: i,
              y: j,
              value: heightMap[i][j],
              deviation: deviation,
              sigma: deviation / stats.stdDev,
              severity: Math.min(1, Math.abs(deviation) / (threshold * 2)),
              type: deviation > 0 ? 'high_spot' : 'low_spot'
            });
          }
        }
      }
    }

    return { anomalies, stats };
  }

  detectLocalAnomalies(heightMap) {
    const anomalies = [];
    const windowSize = this.neighborhoodSize;
    const halfWindow = Math.floor(windowSize / 2);

    for (let i = halfWindow; i < this.gridSize - halfWindow; i++) {
      for (let j = halfWindow; j < this.gridSize - halfWindow; j++) {
        if (!heightMap[i] || heightMap[i][j] <= 0) continue;

        let localSum = 0;
        let localCount = 0;
        const localValues = [];

        for (let di = -halfWindow; di <= halfWindow; di++) {
          for (let dj = -halfWindow; dj <= halfWindow; dj++) {
            const ni = i + di;
            const nj = j + dj;
            if (heightMap[ni] && heightMap[ni][nj] > 0) {
              localSum += heightMap[ni][nj];
              localCount++;
              localValues.push(heightMap[ni][nj]);
            }
          }
        }

        if (localCount < 9) continue;

        const localMean = localSum / localCount;
        let localVar = 0;
        localValues.forEach(v => localVar += Math.pow(v - localMean, 2));
        localVar = localCount > 1 ? localVar / (localCount - 1) : 0;
        const localStd = Math.sqrt(localVar);

        if (localStd > 0) {
          const localDeviation = (heightMap[i][j] - localMean) / localStd;
          
          if (Math.abs(localDeviation) > this.sigmaThreshold * 0.7) {
            anomalies.push({
              x: i,
              y: j,
              value: heightMap[i][j],
              localDeviation,
              localMean,
              localStd,
              severity: Math.min(1, Math.abs(localDeviation) / (this.sigmaThreshold * 1.5)),
              type: localDeviation > 0 ? 'local_high' : 'local_low'
            });
          }
        }
      }
    }

    return anomalies;
  }

  detectEdgeAnomalies(heightMap) {
    const anomalies = [];
    const centerX = this.gridSize / 2;
    const centerY = this.gridSize / 2;
    const maxDist = this.gridSize / 2;

    for (let i = 0; i < this.gridSize; i++) {
      for (let j = 0; j < this.gridSize; j++) {
        if (!heightMap[i] || heightMap[i][j] <= 0) continue;

        const dx = i - centerX;
        const dy = j - centerY;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const normalizedDist = dist / maxDist;

        if (normalizedDist > 0.85 && normalizedDist < 0.98) {
          let radialSum = 0;
          let radialCount = 0;
          
          for (let angle = 0; angle < 360; angle += 45) {
            const rad = angle * Math.PI / 180;
            const ri = Math.round(centerX + Math.cos(rad) * dist);
            const rj = Math.round(centerY + Math.sin(rad) * dist);
            
            if (heightMap[ri] && heightMap[ri][rj] > 0) {
              radialSum += heightMap[ri][rj];
              radialCount++;
            }
          }

          if (radialCount > 0) {
            const radialAvg = radialSum / radialCount;
            const edgeDeviation = heightMap[i][j] - radialAvg;
            
            if (Math.abs(edgeDeviation) > 15) {
              anomalies.push({
                x: i,
                y: j,
                value: heightMap[i][j],
                edgeDeviation,
                radialDistance: normalizedDist,
                severity: Math.min(1, Math.abs(edgeDeviation) / 30),
                type: edgeDeviation > 0 ? 'edge_high' : 'edge_low'
              });
            }
          }
        }
      }
    }

    return anomalies;
  }

  detectTemporalAnomalies(currentHeightMap) {
    if (this.historySnapshots.length < 3) {
      this.historySnapshots.push(currentHeightMap);
      if (this.historySnapshots.length > this.temporalWindow) {
        this.historySnapshots.shift();
      }
      return [];
    }

    const anomalies = [];
    const temporalStats = this.calculateTemporalStats();

    for (let i = 0; i < this.gridSize; i++) {
      for (let j = 0; j < this.gridSize; j++) {
        if (!currentHeightMap[i] || currentHeightMap[i][j] <= 0) continue;

        const currentValue = currentHeightMap[i][j];
        const pointHistory = temporalStats[i]?.[j];
        
        if (pointHistory && pointHistory.stdDev > 0) {
          const zScore = (currentValue - pointHistory.mean) / pointHistory.stdDev;
          
          if (Math.abs(zScore) > this.sigmaThreshold * 0.8) {
            anomalies.push({
              x: i,
              y: j,
              value: currentValue,
              temporalZScore: zScore,
              historicalMean: pointHistory.mean,
              severity: Math.min(1, Math.abs(zScore) / (this.sigmaThreshold * 1.2)),
              type: zScore > 0 ? 'temporal_increase' : 'temporal_decrease'
            });
          }
        }
      }
    }

    this.historySnapshots.push(currentHeightMap);
    if (this.historySnapshots.length > this.temporalWindow) {
      this.historySnapshots.shift();
    }

    return anomalies;
  }

  calculateTemporalStats() {
    const stats = [];

    for (let i = 0; i < this.gridSize; i++) {
      stats[i] = [];
      for (let j = 0; j < this.gridSize; j++) {
        const values = [];
        
        for (let s = 0; s < this.historySnapshots.length; s++) {
          const snapshot = this.historySnapshots[s];
          if (snapshot[i] && snapshot[i][j] > 0) {
            values.push(snapshot[i][j]);
          }
        }

        if (values.length >= 3) {
          const mean = values.reduce((a, b) => a + b, 0) / values.length;
          const variance = values.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / (values.length - 1);
          stats[i][j] = { mean, stdDev: Math.sqrt(variance) };
        } else {
          stats[i][j] = null;
        }
      }
    }

    return stats;
  }

  mergeAnomalyRegions(anomalies) {
    if (anomalies.length === 0) return [];

    const visited = new Set();
    const regions = [];

    for (const anomaly of anomalies) {
      const key = `${anomaly.x},${anomaly.y}`;
      if (visited.has(key)) continue;

      const region = {
        points: [],
        centerX: 0,
        centerY: 0,
        avgValue: 0,
        maxSeverity: 0,
        type: anomaly.type,
        size: 0
      };

      const queue = [anomaly];
      let sumX = 0, sumY = 0, sumValue = 0;

      while (queue.length > 0) {
        const current = queue.shift();
        const currentKey = `${current.x},${current.y}`;
        
        if (visited.has(currentKey)) continue;
        visited.add(currentKey);

        region.points.push(current);
        sumX += current.x;
        sumY += current.y;
        sumValue += current.value;
        region.maxSeverity = Math.max(region.maxSeverity, current.severity || 0);

        const neighbors = [
          { x: current.x - 1, y: current.y },
          { x: current.x + 1, y: current.y },
          { x: current.x, y: current.y - 1 },
          { x: current.x, y: current.y + 1 }
        ];

        for (const neighbor of neighbors) {
          const neighborKey = `${neighbor.x},${neighbor.y}`;
          const found = anomalies.find(a => a.x === neighbor.x && a.y === neighbor.y);
          if (found && !visited.has(neighborKey)) {
            queue.push(found);
          }
        }
      }

      region.size = region.points.length;
      if (region.size >= this.minRegionSize) {
        region.centerX = Math.round(sumX / region.size);
        region.centerY = Math.round(sumY / region.size);
        region.avgValue = sumValue / region.size;
        regions.push(region);
      }
    }

    return regions.sort((a, b) => b.maxSeverity - a.maxSeverity);
  }

  generateAnomalyMask(anomalies, regions) {
    const mask = [];
    for (let i = 0; i < this.gridSize; i++) {
      mask[i] = [];
      for (let j = 0; j < this.gridSize; j++) {
        mask[i][j] = { type: 'normal', severity: 0 };
      }
    }

    anomalies.forEach(a => {
      if (mask[a.x] && mask[a.x][a.y]) {
        mask[a.x][a.y] = { type: a.type, severity: a.severity || 0.5 };
      }
    });

    regions.forEach((region, idx) => {
      region.points.forEach(p => {
        if (mask[p.x] && mask[p.x][p.y]) {
          mask[p.x][p.y] = { 
            type: 'region_' + idx, 
            severity: region.maxSeverity,
            regionId: idx
          };
        }
      });
    });

    return mask;
  }

  analyze(heightMap) {
    const globalResult = this.detectGlobalAnomalies(heightMap);
    const localAnomalies = this.detectLocalAnomalies(heightMap);
    const edgeAnomalies = this.detectEdgeAnomalies(heightMap);
    const temporalAnomalies = this.detectTemporalAnomalies(heightMap);

    const allAnomalies = [
      ...globalResult.anomalies,
      ...localAnomalies,
      ...edgeAnomalies,
      ...temporalAnomalies
    ];

    const regions = this.mergeAnomalyRegions(allAnomalies);
    const anomalyMask = this.generateAnomalyMask(allAnomalies, regions);

    return {
      globalStats: globalResult.stats,
      globalAnomalies: globalResult.anomalies,
      localAnomalies,
      edgeAnomalies,
      temporalAnomalies,
      allAnomalies,
      regions,
      anomalyMask,
      summary: {
        totalAnomalies: allAnomalies.length,
        globalCount: globalResult.anomalies.length,
        localCount: localAnomalies.length,
        edgeCount: edgeAnomalies.length,
        temporalCount: temporalAnomalies.length,
        regionCount: regions.length,
        hasCritical: regions.some(r => r.maxSeverity > 0.7)
      }
    };
  }
}

module.exports = AnomalyDetector;
