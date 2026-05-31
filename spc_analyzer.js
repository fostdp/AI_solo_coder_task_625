class SPCAnalyzer {
  constructor(options = {}) {
    this.controlLimits = {};
    this.historyData = {};
    this.westernElectricRules = options.westernElectricRules !== false;
    this.nelsonRules = options.nelsonRules !== false;
    this.sampleSize = options.sampleSize || 5;
    this.alpha = options.alpha || 0.0027;
  }

  calculateControlLimits(data, metricName) {
    if (!data || data.length === 0) {
      return null;
    }

    const values = data.map(d => typeof d === 'number' ? d : d.value);
    const n = values.length;

    const mean = values.reduce((a, b) => a + b, 0) / n;
    
    const squaredDiffs = values.map(v => Math.pow(v - mean, 2));
    const variance = squaredDiffs.reduce((a, b) => a + b, 0) / (n - 1);
    const stdDev = Math.sqrt(variance);

    const zScore = this.calculateZScore(this.alpha);

    const ucl = mean + zScore * stdDev;
    const lcl = mean - zScore * stdDev;

    const ranges = this.calculateMovingRanges(values, this.sampleSize);
    const avgRange = ranges.reduce((a, b) => a + b, 0) / ranges.length;

    const limits = {
      metricName,
      ucl,
      lcl,
      target: mean,
      mean,
      stdDev,
      avgRange,
      sampleSize: this.sampleSize,
      sampleCount: n,
      warningUcl: mean + (zScore / 3) * 2 * stdDev,
      warningLcl: mean - (zScore / 3) * 2 * stdDev,
      calculatedAt: Date.now()
    };

    this.controlLimits[metricName] = limits;
    return limits;
  }

  calculateZScore(alpha) {
    return 2.576;
  }

  calculateMovingRanges(data, windowSize) {
    const ranges = [];
    for (let i = windowSize - 1; i < data.length; i++) {
      const window = data.slice(i - windowSize + 1, i + 1);
      const range = Math.max(...window) - Math.min(...window);
      ranges.push(range);
    }
    return ranges;
  }

  checkPoint(value, metricName, timestamp) {
    const limits = this.controlLimits[metricName];
    if (!limits) {
      return { value, status: 'unknown', violations: [] };
    }

    const violations = [];

    if (value > limits.ucl || value < limits.lcl) {
      violations.push({
        type: 'control_limit',
        severity: 'critical',
        message: `Value ${value.toFixed(2)} exceeds control limits [${limits.lcl.toFixed(2)}, ${limits.ucl.toFixed(2)}]`
      });
    }

    if (value > limits.warningUcl || value < limits.warningLcl) {
      violations.push({
        type: 'warning_limit',
        severity: 'warning',
        message: `Value ${value.toFixed(2)} in warning zone`
      });
    }

    if (!this.historyData[metricName]) {
      this.historyData[metricName] = [];
    }
    
    this.historyData[metricName].push({ value, timestamp: timestamp || Date.now() });
    
    if (this.historyData[metricName].length > 100) {
      this.historyData[metricName].shift();
    }

    if (this.westernElectricRules) {
      const weViolations = this.checkWesternElectricRules(metricName);
      violations.push(...weViolations);
    }

    if (this.nelsonRules) {
      const nelsonViolations = this.checkNelsonRules(metricName);
      violations.push(...nelsonViolations);
    }

    let status = 'normal';
    if (violations.some(v => v.severity === 'critical')) {
      status = 'critical';
    } else if (violations.some(v => v.severity === 'warning')) {
      status = 'warning';
    }

    return {
      value,
      status,
      violations,
      limits,
      timestamp: timestamp || Date.now()
    };
  }

  checkWesternElectricRules(metricName) {
    const violations = [];
    const history = this.historyData[metricName] || [];
    const limits = this.controlLimits[metricName];
    
    if (!limits || history.length < 2) return violations;

    const recent = history.slice(-9);
    const lastValue = recent[recent.length - 1].value;

    if (history.length >= 2) {
      const last9 = history.slice(-9);
      const allAbove = last9.every(p => p.value > limits.mean);
      const allBelow = last9.every(p => p.value < limits.mean);
      if (allAbove || allBelow) {
        violations.push({
          type: 'we_rule_1',
          severity: 'warning',
          message: '9 consecutive points on same side of center line'
        });
      }
    }

    if (history.length >= 6) {
      const last6 = history.slice(-6);
      let increasing = true;
      let decreasing = true;
      for (let i = 1; i < last6.length; i++) {
        if (last6[i].value <= last6[i-1].value) increasing = false;
        if (last6[i].value >= last6[i-1].value) decreasing = false;
      }
      if (increasing || decreasing) {
        violations.push({
          type: 'we_rule_2',
          severity: 'warning',
          message: '6 consecutive points increasing or decreasing'
        });
      }
    }

    if (history.length >= 14) {
      const last14 = history.slice(-14);
      let alternating = true;
      for (let i = 2; i < last14.length; i++) {
        const isUp = last14[i].value > last14[i-1].value && last14[i-1].value < last14[i-2].value;
        const isDown = last14[i].value < last14[i-1].value && last14[i-1].value > last14[i-2].value;
        if (!isUp && !isDown) {
          alternating = false;
          break;
        }
      }
      if (alternating) {
        violations.push({
          type: 'we_rule_3',
          severity: 'warning',
          message: '14 consecutive points alternating up and down'
        });
      }
    }

    return violations;
  }

  checkNelsonRules(metricName) {
    const violations = [];
    const history = this.historyData[metricName] || [];
    const limits = this.controlLimits[metricName];
    
    if (!limits || history.length < 2) return violations;

    if (history.length >= 3) {
      const last3 = history.slice(-3);
      const sigma = limits.stdDev;
      const beyond2Sigma = last3.filter(p => 
        Math.abs(p.value - limits.mean) > 2 * sigma
      ).length;
      
      if (beyond2Sigma >= 2) {
        violations.push({
          type: 'nelson_rule_2',
          severity: 'warning',
          message: '2 out of 3 consecutive points beyond 2 sigma'
        });
      }
    }

    if (history.length >= 5) {
      const last5 = history.slice(-5);
      const sigma = limits.stdDev;
      const beyond1Sigma = last5.filter(p => 
        Math.abs(p.value - limits.mean) > sigma
      ).length;
      
      if (beyond1Sigma >= 4) {
        violations.push({
          type: 'nelson_rule_3',
          severity: 'warning',
          message: '4 out of 5 consecutive points beyond 1 sigma'
        });
      }
    }

    if (history.length >= 15) {
      const last15 = history.slice(-15);
      const sigma = limits.stdDev;
      const within1Sigma = last15.every(p => 
        Math.abs(p.value - limits.mean) < sigma
      );
      
      if (within1Sigma) {
        violations.push({
          type: 'nelson_rule_4',
          severity: 'warning',
          message: '15 consecutive points within 1 sigma of center line'
        });
      }
    }

    return violations;
  }

  analyzeProcessCapability(values, specLimits) {
    if (!values || values.length === 0) return null;

    const n = values.length;
    const mean = values.reduce((a, b) => a + b, 0) / n;
    const stdDev = Math.sqrt(
      values.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / (n - 1)
    );

    const cp = (specLimits.upper - specLimits.lower) / (6 * stdDev);
    const cpupper = (specLimits.upper - mean) / (3 * stdDev);
    const cplower = (mean - specLimits.lower) / (3 * stdDev);
    const cpk = Math.min(cpupper, cplower);

    const pp = (specLimits.upper - specLimits.lower) / (6 * stdDev);
    const ppk = Math.min(
      (specLimits.upper - mean) / (3 * stdDev),
      (mean - specLimits.lower) / (3 * stdDev)
    );

    return {
      cp,
      cpk,
      cpupper,
      cplower,
      pp,
      ppk,
      mean,
      stdDev,
      sampleSize: n,
      specLimits
    };
  }

  generateSPCReport(metricName, data) {
    const values = data.map(d => typeof d === 'number' ? d : d.value);
    const limits = this.calculateControlLimits(values, metricName);
    
    const results = values.map((v, i) => 
      this.checkPoint(v, metricName, data[i]?.timestamp || Date.now() + i)
    );

    const violations = results.filter(r => r.violations.length > 0);
    const criticalCount = results.filter(r => r.status === 'critical').length;
    const warningCount = results.filter(r => r.status === 'warning').length;

    return {
      metricName,
      limits,
      totalPoints: results.length,
      normalCount: results.length - criticalCount - warningCount,
      warningCount,
      criticalCount,
      violations: violations.map(v => ({
        value: v.value,
        timestamp: v.timestamp,
        violations: v.violations
      })),
      generatedAt: Date.now()
    };
  }
}

module.exports = SPCAnalyzer;
