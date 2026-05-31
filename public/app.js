const waferCanvas = document.getElementById('waferCanvas');
const waferCtx = waferCanvas.getContext('2d');
const profileCanvas = document.getElementById('profileCanvas');
const profileCtx = profileCanvas.getContext('2d');
const pressureCanvas = document.getElementById('pressureCanvas');
const pressureCtx = pressureCanvas ? pressureCanvas.getContext('2d') : null;
const anomalyCanvas = document.getElementById('anomalyCanvas');
const anomalyCtx = anomalyCanvas ? anomalyCanvas.getContext('2d') : null;
const colorbar = document.getElementById('colorbar');

const pressureSlider = document.getElementById('pressureSlider');
const speedSlider = document.getElementById('speedSlider');
const kSlider = document.getElementById('kSlider');
const slurrySlider = document.getElementById('slurrySlider');
const chemSlider = document.getElementById('chemSlider');
const pressureValue = document.getElementById('pressureValue');
const speedValue = document.getElementById('speedValue');
const kValue = document.getElementById('kValue');
const slurryValue = document.getElementById('slurryValue');
const chemValue = document.getElementById('chemValue');

const startBtn = document.getElementById('startBtn');
const pauseBtn = document.getElementById('pauseBtn');
const resetBtn = document.getElementById('resetBtn');
const saveParamsBtn = document.getElementById('saveParamsBtn');
const paramNameInput = document.getElementById('paramName');
const savedParamsDiv = document.getElementById('savedParams');

const avgHeightDisplay = document.getElementById('avgHeight');
const heightRangeDisplay = document.getElementById('heightRange');
const uniformityDisplay = document.getElementById('uniformity');
const mrrDisplay = document.getElementById('mrr');
const polishTimeDisplay = document.getElementById('polishTime');
const simStatusDisplay = document.getElementById('simStatus');
const padStatusDisplay = document.getElementById('padStatus');
const padProgressBar = document.getElementById('padProgress');
const mechanicalMrrDisplay = document.getElementById('mechanicalMrr');
const chemicalMrrDisplay = document.getElementById('chemicalMrr');
const densityDisplay = document.getElementById('avgDensity');
const anomalyCountDisplay = document.getElementById('anomalyCount');
const criticalCountDisplay = document.getElementById('criticalCount');
const spcStatusDisplay = document.getElementById('spcStatus');

const GRID_SIZE = 100;
const WAFER_RADIUS_MM = 150;
const PAD_RADIUS_MM = 200;

let params = {
  pressure: 5.0,
  rotationSpeed: 60,
  kFactor: 0.8,
  slurryConcentration: 1.0,
  chemicalMechanicalRatio: 0.4
};

let heightMap = [];
let isRunning = false;
let animationId = null;
let lastTime = 0;
let polishTime = 0;
let currentParamsId = null;
let snapshotInterval = 0;

let globalParams = null;
let slurryParams = null;
let padState = null;
let currentSimulationData = null;
let currentAnomalyResult = null;

let anomalyHistory = [];
let spcHistory = {
  mrr: [],
  heightRange: [],
  uniformity: []
};

function initHeightMap() {
  heightMap = [];
  const centerX = GRID_SIZE / 2;
  const centerY = GRID_SIZE / 2;
  const maxDist = GRID_SIZE / 2;

  for (let i = 0; i < GRID_SIZE; i++) {
    heightMap[i] = [];
    for (let j = 0; j < GRID_SIZE; j++) {
      const dx = i - centerX;
      const dy = j - centerY;
      const dist = Math.sqrt(dx * dx + dy * dy) / maxDist;
      
      if (dist > 0.95) {
        heightMap[i][j] = 0;
      } else {
        const baseHeight = 500;
        const edgeEffect = Math.sin(dist * Math.PI) * 30;
        const pattern1 = Math.sin(i * 0.3) * Math.cos(j * 0.3) * 40;
        const pattern2 = Math.sin(i * 0.1 + j * 0.15) * 25;
        const noise = (Math.random() - 0.5) * 20;
        heightMap[i][j] = baseHeight + edgeEffect + pattern1 + pattern2 + noise;
      }
    }
  }
}

function initContactMechanics() {
  globalParams = ContactMechanics.createGlobalParams(
    params.pressure,
    params.rotationSpeed,
    params.kFactor
  );
  globalParams.chemicalMechanicalRatio = params.chemicalMechanicalRatio;
  
  slurryParams = ContactMechanics.createSlurryParams();
  slurryParams.concentration = params.slurryConcentration;
  
  padState = ContactMechanics.createPadState();
}

function updateHeightMap(deltaTime) {
  if (!globalParams) {
    initContactMechanics();
  }
  
  globalParams.appliedPressure = params.pressure;
  globalParams.rotationSpeed = params.rotationSpeed;
  globalParams.prestonCoefficient = params.kFactor;
  globalParams.chemicalMechanicalRatio = params.chemicalMechanicalRatio;
  slurryParams.concentration = params.slurryConcentration;
  
  currentSimulationData = ContactMechanics.simulatePolishingStep(
    heightMap,
    globalParams,
    slurryParams,
    padState,
    deltaTime,
    polishTime
  );
}

function calculateStats() {
  let sum = 0;
  let count = 0;
  let maxH = -Infinity;
  let minH = Infinity;

  for (let i = 0; i < GRID_SIZE; i++) {
    for (let j = 0; j < GRID_SIZE; j++) {
      if (heightMap[i][j] > 0) {
        sum += heightMap[i][j];
        count++;
        maxH = Math.max(maxH, heightMap[i][j]);
        minH = Math.min(minH, heightMap[i][j]);
      }
    }
  }

  const avgH = sum / count;
  const range = maxH - minH;

  let variance = 0;
  for (let i = 0; i < GRID_SIZE; i++) {
    for (let j = 0; j < GRID_SIZE; j++) {
      if (heightMap[i][j] > 0) {
        variance += Math.pow(heightMap[i][j] - avgH, 2);
      }
    }
  }
  const stdDev = Math.sqrt(variance / count);
  const uniformity = Math.max(0, 100 - (stdDev / avgH) * 100);

  return { avgH, maxH, minH, range, uniformity };
}

function getHeightColor(height, minH, maxH, anomalyData) {
  if (height <= 0) return 'rgba(0, 0, 0, 0)';
  
  if (anomalyData && anomalyData.type !== 'normal') {
    const severity = anomalyData.severity || 0.5;
    if (anomalyData.type.includes('high')) {
      const r = Math.floor(255);
      const g = Math.floor(100 * (1 - severity));
      const b = Math.floor(100 * (1 - severity));
      return `rgba(${r}, ${g}, ${b}, ${0.5 + severity * 0.5})`;
    } else if (anomalyData.type.includes('low')) {
      const r = Math.floor(100 * (1 - severity));
      const g = Math.floor(100 * (1 - severity));
      const b = Math.floor(255);
      return `rgba(${r}, ${g}, ${b}, ${0.5 + severity * 0.5})`;
    } else {
      const r = Math.floor(255 * severity);
      const g = Math.floor(255);
      const b = Math.floor(0);
      return `rgba(${r}, ${g}, ${b}, ${0.5 + severity * 0.5})`;
    }
  }
  
  const normalized = (height - minH) / (maxH - minH);
  const clamped = Math.max(0, Math.min(1, normalized));
  
  const r = Math.floor(255 * clamped);
  const g = Math.floor(255 * (1 - Math.abs(clamped - 0.5) * 2));
  const b = Math.floor(255 * (1 - clamped));
  
  return `rgb(${r}, ${g}, ${b})`;
}

function detectLocalAnomalies() {
  const stats = calculateStats();
  const anomalies = [];
  const threshold = 3 * stats.stdDev;

  for (let i = 0; i < GRID_SIZE; i++) {
    for (let j = 0; j < GRID_SIZE; j++) {
      if (heightMap[i][j] > 0) {
        const deviation = heightMap[i][j] - stats.avgH;
        
        if (Math.abs(deviation) > threshold) {
          anomalies.push({
            x: i,
            y: j,
            value: heightMap[i][j],
            deviation: deviation,
            severity: Math.min(1, Math.abs(deviation) / (threshold * 2)),
            type: deviation > 0 ? 'high_spot' : 'low_spot'
          });
        }
      }
    }
  }

  return { anomalies, stats };
}

function drawWafer(showAnomalies = true) {
  const width = waferCanvas.width;
  const height = waferCanvas.height;
  const cellSize = width / GRID_SIZE;

  waferCtx.clearRect(0, 0, width, height);

  const stats = calculateStats();
  const minH = stats.minH;
  const maxH = stats.maxH;

  let anomalyMap = null;
  if (showAnomalies && currentAnomalyResult) {
    anomalyMap = currentAnomalyResult.anomalyMask;
  }

  const centerX = width / 2;
  const centerY = height / 2;
  const radius = width / 2 - 10;

  waferCtx.save();
  waferCtx.beginPath();
  waferCtx.arc(centerX, centerY, radius, 0, Math.PI * 2);
  waferCtx.clip();

  for (let i = 0; i < GRID_SIZE; i++) {
    for (let j = 0; j < GRID_SIZE; j++) {
      const x = j * cellSize;
      const y = i * cellSize;
      const h = heightMap[i][j];
      const anomalyData = anomalyMap ? anomalyMap[i]?.[j] : null;
      waferCtx.fillStyle = getHeightColor(h, minH, maxH, anomalyData);
      waferCtx.fillRect(x, y, cellSize + 1, cellSize + 1);
    }
  }

  waferCtx.restore();

  if (showAnomalies && currentAnomalyResult && currentAnomalyResult.regions) {
    drawAnomalyRegions(width, height, cellSize);
  }

  const padAngle = polishTime * (params.rotationSpeed * 2 * Math.PI) / 60;
  const padOffsetX = Math.cos(padAngle) * 30;
  const padOffsetY = Math.sin(padAngle) * 30;
  const padRadius = radius * 0.8;

  waferCtx.save();
  waferCtx.strokeStyle = 'rgba(0, 212, 255, 0.4)';
  waferCtx.lineWidth = 2;
  waferCtx.setLineDash([5, 5]);
  waferCtx.beginPath();
  waferCtx.arc(centerX + padOffsetX, centerY + padOffsetY, padRadius, 0, Math.PI * 2);
  waferCtx.stroke();

  waferCtx.beginPath();
  waferCtx.arc(centerX + padOffsetX, centerY + padOffsetY, 5, 0, Math.PI * 2);
  waferCtx.fillStyle = 'rgba(0, 212, 255, 0.8)';
  waferCtx.fill();
  waferCtx.restore();

  waferCtx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
  waferCtx.lineWidth = 2;
  waferCtx.beginPath();
  waferCtx.arc(centerX, centerY, radius, 0, Math.PI * 2);
  waferCtx.stroke();

  waferCtx.fillStyle = 'rgba(255, 255, 255, 0.7)';
  waferCtx.font = '12px Arial';
  waferCtx.textAlign = 'center';
  waferCtx.fillText('晶圆形貌热力图', centerX, 20);
}

function drawAnomalyRegions(width, height, cellSize) {
  const regions = currentAnomalyResult.regions || [];
  
  waferCtx.save();
  
  regions.forEach((region, index) => {
    const severity = region.maxSeverity || 0.5;
    const isCritical = severity > 0.7;
    
    waferCtx.strokeStyle = isCritical 
      ? `rgba(255, 0, 0, ${0.8})` 
      : `rgba(255, 200, 0, ${0.6})`;
    waferCtx.lineWidth = isCritical ? 2 : 1.5;
    waferCtx.setLineDash(isCritical ? [] : [4, 4]);
    
    const centerX = region.centerY * cellSize + cellSize / 2;
    const centerY = region.centerX * cellSize + cellSize / 2;
    const regionRadius = Math.sqrt(region.size) * cellSize * 0.7;
    
    waferCtx.beginPath();
    waferCtx.arc(centerX, centerY, regionRadius, 0, Math.PI * 2);
    waferCtx.stroke();
    
    if (isCritical) {
      waferCtx.fillStyle = 'rgba(255, 0, 0, 0.9)';
      waferCtx.font = 'bold 11px Arial';
      waferCtx.textAlign = 'center';
      waferCtx.fillText(`!${index + 1}`, centerX, centerY + 4);
    }
  });
  
  waferCtx.restore();
}

function drawAnomalyOverlay() {
  if (!anomalyCtx || !currentAnomalyResult) return;
  
  const width = anomalyCanvas.width;
  const height = anomalyCanvas.height;
  const cellSize = width / GRID_SIZE;
  
  anomalyCtx.clearRect(0, 0, width, height);
  
  const centerX = width / 2;
  const centerY = height / 2;
  const radius = width / 2 - 10;
  
  anomalyCtx.save();
  anomalyCtx.beginPath();
  anomalyCtx.arc(centerX, centerY, radius, 0, Math.PI * 2);
  anomalyCtx.clip();
  
  anomalyCtx.fillStyle = 'rgba(0, 0, 0, 0.3)';
  anomalyCtx.fillRect(0, 0, width, height);
  
  const anomalyMask = currentAnomalyResult.anomalyMask || [];
  
  for (let i = 0; i < GRID_SIZE; i++) {
    for (let j = 0; j < GRID_SIZE; j++) {
      const anomaly = anomalyMask[i]?.[j];
      if (anomaly && anomaly.type !== 'normal') {
        const x = j * cellSize;
        const y = i * cellSize;
        const severity = anomaly.severity || 0.5;
        
        let color;
        if (anomaly.type.includes('high')) {
          color = `rgba(255, ${Math.floor(150 * (1 - severity))}, 0, ${0.4 + severity * 0.6})`;
        } else if (anomaly.type.includes('low')) {
          color = `rgba(0, ${Math.floor(150 * (1 - severity))}, 255, ${0.4 + severity * 0.6})`;
        } else {
          color = `rgba(255, 255, 0, ${0.4 + severity * 0.6})`;
        }
        
        anomalyCtx.fillStyle = color;
        anomalyCtx.fillRect(x, y, cellSize + 1, cellSize + 1);
      }
    }
  }
  
  anomalyCtx.restore();
  
  const regions = currentAnomalyResult.regions || [];
  anomalyCtx.save();
  
  regions.forEach((region, index) => {
    const cx = region.centerY * cellSize + cellSize / 2;
    const cy = region.centerX * cellSize + cellSize / 2;
    const r = Math.sqrt(region.size) * cellSize * 0.6;
    
    anomalyCtx.strokeStyle = region.maxSeverity > 0.7 ? '#ff0000' : '#ffaa00';
    anomalyCtx.lineWidth = 2;
    anomalyCtx.beginPath();
    anomalyCtx.arc(cx, cy, r, 0, Math.PI * 2);
    anomalyCtx.stroke();
    
    anomalyCtx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    anomalyCtx.font = 'bold 12px Arial';
    anomalyCtx.textAlign = 'center';
    anomalyCtx.fillText(index + 1, cx, cy + 4);
  });
  
  anomalyCtx.restore();
  
  anomalyCtx.fillStyle = 'rgba(255, 255, 255, 0.8)';
  anomalyCtx.font = '12px Arial';
  anomalyCtx.textAlign = 'center';
  anomalyCtx.fillText('异常区域检测', centerX, 20);
  
  const summary = currentAnomalyResult.summary || {};
  anomalyCtx.font = '10px Arial';
  anomalyCtx.textAlign = 'left';
  anomalyCtx.fillStyle = 'rgba(255, 255, 255, 0.7)';
  anomalyCtx.fillText(`异常点: ${summary.totalAnomalies || 0}`, 10, height - 30);
  anomalyCtx.fillText(`区域: ${summary.regionCount || 0}`, 10, height - 15);
}

function drawProfile() {
  const width = profileCanvas.width;
  const height = profileCanvas.height;

  profileCtx.clearRect(0, 0, width, height);

  profileCtx.fillStyle = 'rgba(255, 255, 255, 0.05)';
  profileCtx.fillRect(0, 0, width, height);

  profileCtx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  profileCtx.lineWidth = 1;
  for (let i = 0; i <= 5; i++) {
    const y = (height / 5) * i;
    profileCtx.beginPath();
    profileCtx.moveTo(0, y);
    profileCtx.lineTo(width, y);
    profileCtx.stroke();
  }

  const midRow = Math.floor(GRID_SIZE / 2);
  const validPoints = [];
  
  for (let j = 0; j < GRID_SIZE; j++) {
    if (heightMap[midRow][j] > 0) {
      validPoints.push({ j, h: heightMap[midRow][j] });
    }
  }

  if (validPoints.length < 2) return;

  const stats = calculateStats();
  const minH = Math.max(0, stats.minH - 50);
  const maxH = stats.maxH + 50;
  const hRange = maxH - minH;

  profileCtx.beginPath();
  profileCtx.strokeStyle = '#00d4ff';
  profileCtx.lineWidth = 2;

  for (let i = 0; i < validPoints.length; i++) {
    const point = validPoints[i];
    const x = (point.j / (GRID_SIZE - 1)) * width;
    const y = height - ((point.h - minH) / hRange) * (height - 20) - 10;
    
    if (i === 0) {
      profileCtx.moveTo(x, y);
    } else {
      profileCtx.lineTo(x, y);
    }
  }
  profileCtx.stroke();

  if (currentAnomalyResult && currentAnomalyResult.anomalies) {
    const anomalies = currentAnomalyResult.anomalies.filter(a => a.x === midRow);
    anomalies.forEach(anomaly => {
      const x = (anomaly.y / (GRID_SIZE - 1)) * width;
      const y = height - ((anomaly.value - minH) / hRange) * (height - 20) - 10;
      
      profileCtx.beginPath();
      profileCtx.strokeStyle = anomaly.severity > 0.7 ? '#ff4757' : '#ffaa00';
      profileCtx.lineWidth = 2;
      profileCtx.arc(x, y, 5, 0, Math.PI * 2);
      profileCtx.stroke();
    });
  }

  profileCtx.fillStyle = 'rgba(255, 255, 255, 0.6)';
  profileCtx.font = '11px Arial';
  profileCtx.textAlign = 'left';
  profileCtx.fillText('中心剖面图 (Y=' + midRow + ')', 10, 15);
  profileCtx.textAlign = 'right';
  profileCtx.fillText(maxH.toFixed(0) + ' nm', width - 10, 15);
  profileCtx.fillText(minH.toFixed(0) + ' nm', width - 10, height - 5);
}

function calculateAvgMRR() {
  if (!currentSimulationData || !currentSimulationData.mrrDistribution) {
    return { total: 0, mechanical: 0, chemical: 0 };
  }
  
  let totalMRR = 0;
  let mechanicalMRR = 0;
  let chemicalMRR = 0;
  let count = 0;
  
  for (let i = 0; i < GRID_SIZE; i++) {
    for (let j = 0; j < GRID_SIZE; j++) {
      if (heightMap[i][j] > 0) {
        const mrr = currentSimulationData.mrrDistribution[i][j];
        totalMRR += mrr.totalMRR;
        mechanicalMRR += mrr.mechanicalMRR;
        chemicalMRR += mrr.chemicalMRR;
        count++;
      }
    }
  }
  
  return {
    total: count > 0 ? totalMRR / count * 10 : 0,
    mechanical: count > 0 ? mechanicalMRR / count * 10 : 0,
    chemical: count > 0 ? chemicalMRR / count * 10 : 0
  };
}

function calculateAvgDensity() {
  if (!currentSimulationData || !currentSimulationData.densityMap) {
    return 50;
  }
  
  let sum = 0;
  let count = 0;
  
  for (let i = 0; i < GRID_SIZE; i++) {
    for (let j = 0; j < GRID_SIZE; j++) {
      if (heightMap[i][j] > 0) {
        sum += currentSimulationData.densityMap[i][j];
        count++;
      }
    }
  }
  
  return count > 0 ? (sum / count * 100) : 50;
}

function updateSPCData(stats, mrrData) {
  spcHistory.mrr.push(mrrData.total);
  spcHistory.heightRange.push(stats.range);
  spcHistory.uniformity.push(stats.uniformity);
  
  if (spcHistory.mrr.length > 100) {
    spcHistory.mrr.shift();
    spcHistory.heightRange.shift();
    spcHistory.uniformity.shift();
  }
}

function checkSPCStatus() {
  if (spcHistory.mrr.length < 10) return 'warming';
  
  const mrr = spcHistory.mrr;
  const mean = mrr.reduce((a, b) => a + b, 0) / mrr.length;
  const variance = mrr.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / (mrr.length - 1);
  const stdDev = Math.sqrt(variance);
  
  const ucl = mean + 3 * stdDev;
  const lcl = mean - 3 * stdDev;
  
  const lastValue = mrr[mrr.length - 1];
  
  if (lastValue > ucl || lastValue < lcl) {
    return 'critical';
  }
  
  let consecutiveAbove = 0;
  let consecutiveBelow = 0;
  for (let i = mrr.length - 1; i >= 0 && i >= mrr.length - 9; i--) {
    if (mrr[i] > mean) consecutiveAbove++;
    else consecutiveBelow++;
  }
  
  if (consecutiveAbove >= 9 || consecutiveBelow >= 9) {
    return 'warning';
  }
  
  return 'normal';
}

function updateDisplay(stats) {
  avgHeightDisplay.textContent = stats.avgH.toFixed(1);
  heightRangeDisplay.textContent = stats.range.toFixed(1);
  uniformityDisplay.textContent = stats.uniformity.toFixed(1) + '%';
  
  const mrrData = calculateAvgMRR();
  mrrDisplay.textContent = mrrData.total.toFixed(2);
  
  if (mechanicalMrrDisplay) {
    mechanicalMrrDisplay.textContent = mrrData.mechanical.toFixed(2);
  }
  if (chemicalMrrDisplay) {
    chemicalMrrDisplay.textContent = mrrData.chemical.toFixed(2);
  }
  if (densityDisplay) {
    densityDisplay.textContent = calculateAvgDensity().toFixed(1);
  }
  
  if (currentAnomalyResult) {
    if (anomalyCountDisplay) {
      anomalyCountDisplay.textContent = currentAnomalyResult.summary.totalAnomalies || 0;
    }
    if (criticalCountDisplay) {
      const criticalCount = (currentAnomalyResult.regions || []).filter(r => r.maxSeverity > 0.7).length;
      criticalCountDisplay.textContent = criticalCount;
    }
  }
  
  if (spcStatusDisplay) {
    const spcStatus = checkSPCStatus();
    spcStatusDisplay.textContent = spcStatus;
    spcStatusDisplay.className = 'spc-status ' + spcStatus;
  }
  
  polishTimeDisplay.textContent = polishTime.toFixed(1);
  
  const wearFactor = padState ? padState.wearFactor : 1.0;
  const padPercent = Math.round(wearFactor * 100);
  padStatusDisplay.textContent = padPercent + '%';
  padProgressBar.style.width = padPercent + '%';
  
  if (wearFactor > 0.7) {
    padProgressBar.style.background = 'linear-gradient(90deg, #00ff88, #00d4ff)';
  } else if (wearFactor > 0.4) {
    padProgressBar.style.background = 'linear-gradient(90deg, #ffaa00, #ff8800)';
  } else {
    padProgressBar.style.background = 'linear-gradient(90deg, #ff4757, #ff3838)';
  }
  
  updateSPCData(stats, mrrData);
}

function animate(timestamp) {
  if (!isRunning) return;

  const deltaTime = (timestamp - lastTime) / 1000;
  lastTime = timestamp;

  if (deltaTime > 0 && deltaTime < 0.1) {
    updateHeightMap(deltaTime);
    polishTime += deltaTime;
    snapshotInterval += deltaTime;
    
    currentAnomalyResult = detectLocalAnomalies();

    if (snapshotInterval >= 2 && currentParamsId) {
      saveSnapshot();
      snapshotInterval = 0;
    }
  }

  const stats = calculateStats();
  drawWafer(true);
  drawProfile();
  if (pressureCtx) drawPressureMap();
  if (anomalyCtx) drawAnomalyOverlay();
  updateDisplay(stats);

  animationId = requestAnimationFrame(animate);
}

function startSimulation() {
  if (isRunning) return;
  isRunning = true;
  lastTime = performance.now();
  simStatusDisplay.textContent = '运行中';
  simStatusDisplay.style.color = '#00ff88';
  animationId = requestAnimationFrame(animate);
}

function pauseSimulation() {
  isRunning = false;
  simStatusDisplay.textContent = '已暂停';
  simStatusDisplay.style.color = '#ffaa00';
  if (animationId) {
    cancelAnimationFrame(animationId);
    animationId = null;
  }
}

function drawPressureMap() {
  if (!pressureCtx || !currentSimulationData) return;
  
  const width = pressureCanvas.width;
  const height = pressureCanvas.height;
  const cellSize = width / GRID_SIZE;

  pressureCtx.clearRect(0, 0, width, height);

  const centerX = width / 2;
  const centerY = height / 2;
  const radius = width / 2 - 10;

  pressureCtx.save();
  pressureCtx.beginPath();
  pressureCtx.arc(centerX, centerY, radius, 0, Math.PI * 2);
  pressureCtx.clip();

  let maxP = 0;
  for (let i = 0; i < GRID_SIZE; i++) {
    for (let j = 0; j < GRID_SIZE; j++) {
      maxP = Math.max(maxP, currentSimulationData.pressureDistribution[i][j]);
    }
  }

  for (let i = 0; i < GRID_SIZE; i++) {
    for (let j = 0; j < GRID_SIZE; j++) {
      const x = j * cellSize;
      const y = i * cellSize;
      const p = currentSimulationData.pressureDistribution[i][j];
      const normalized = maxP > 0 ? Math.min(1, p / maxP) : 0;
      const r = Math.floor(255 * normalized);
      const g = Math.floor(180 * (1 - normalized));
      const b = Math.floor(255 * (1 - normalized));
      pressureCtx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.8)`;
      pressureCtx.fillRect(x, y, cellSize + 1, cellSize + 1);
    }
  }

  pressureCtx.restore();
  
  pressureCtx.fillStyle = 'rgba(255, 255, 255, 0.7)';
  pressureCtx.font = '12px Arial';
  pressureCtx.textAlign = 'center';
  pressureCtx.fillText('压力分布', centerX, 20);
}

function resetSimulation() {
  pauseSimulation();
  initHeightMap();
  polishTime = 0;
  snapshotInterval = 0;
  initContactMechanics();
  currentAnomalyResult = null;
  spcHistory = {
    mrr: [],
    heightRange: [],
    uniformity: []
  };
  const stats = calculateStats();
  drawWafer(false);
  drawProfile();
  if (pressureCtx) drawPressureMap();
  if (anomalyCtx) {
    anomalyCtx.clearRect(0, 0, anomalyCanvas.width, anomalyCanvas.height);
  }
  updateDisplay(stats);
  simStatusDisplay.textContent = '就绪';
  simStatusDisplay.style.color = '#00d4ff';
}

async function saveParams() {
  const name = paramNameInput.value.trim() || '参数组_' + Date.now();
  
  try {
    const response = await fetch('/api/params', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        pressure: params.pressure,
        rotation_speed: params.rotationSpeed,
        k_factor: params.kFactor
      })
    });
    
    const data = await response.json();
    currentParamsId = data.id;
    paramNameInput.value = '';
    loadSavedParams();
  } catch (err) {
    console.error('保存参数失败:', err);
  }
}

async function loadSavedParams() {
  try {
    const response = await fetch('/api/params');
    const paramsList = await response.json();
    
    savedParamsDiv.innerHTML = '';
    paramsList.forEach(p => {
      const div = document.createElement('div');
      div.className = 'param-item';
      div.innerHTML = `
        <div class="param-name">${p.name}</div>
        <div class="param-details">压力: ${p.pressure} kPa | 转速: ${p.rotation_speed} rpm | K: ${p.k_factor}</div>
      `;
      div.onclick = () => {
        params.pressure = p.pressure;
        params.rotationSpeed = p.rotationSpeed;
        params.kFactor = p.k_factor;
        pressureSlider.value = p.pressure;
        speedSlider.value = p.rotationSpeed;
        kSlider.value = p.k_factor;
        updateSliderDisplays();
        currentParamsId = p.id;
      };
      savedParamsDiv.appendChild(div);
    });
  } catch (err) {
    console.error('加载参数失败:', err);
  }
}

function calculateCenterProfile() {
  const midRow = Math.floor(GRID_SIZE / 2);
  const profile = [];
  const centerX = GRID_SIZE / 2;
  const maxDist = GRID_SIZE / 2;
  
  for (let j = 0; j < GRID_SIZE; j++) {
    const dx = midRow - centerX;
    const dy = j - centerX;
    const dist = Math.sqrt(dx * dx + dy * dy) / maxDist;
    if (dist <= 0.95) {
      profile.push({
        x: j,
        height: heightMap[midRow][j]
      });
    }
  }
  return profile;
}

function calculateRadialProfile() {
  const centerX = GRID_SIZE / 2;
  const centerY = GRID_SIZE / 2;
  const maxDist = GRID_SIZE / 2;
  const numBins = 20;
  const bins = Array(numBins).fill(0);
  const counts = Array(numBins).fill(0);

  for (let i = 0; i < GRID_SIZE; i++) {
    for (let j = 0; j < GRID_SIZE; j++) {
      if (heightMap[i][j] > 0) {
        const dx = i - centerX;
        const dy = j - centerY;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist <= maxDist * 0.95) {
          const binIndex = Math.floor((dist / (maxDist * 0.95)) * (numBins - 1));
          bins[binIndex] += heightMap[i][j];
          counts[binIndex]++;
        }
      }
    }
  }

  const profile = [];
  for (let i = 0; i < numBins; i++) {
    if (counts[i] > 0) {
      profile.push({
        radius: (i / (numBins - 1)) * 100,
        avgHeight: bins[i] / counts[i]
      });
    }
  }
  return profile;
}

function calculateHeightHistogram() {
  const stats = calculateStats();
  const minH = stats.minH;
  const maxH = stats.maxH;
  const numBins = 20;
  const binSize = (maxH - minH) / numBins;
  const bins = Array(numBins).fill(0);

  for (let i = 0; i < GRID_SIZE; i++) {
    for (let j = 0; j < GRID_SIZE; j++) {
      if (heightMap[i][j] > 0) {
        const binIndex = Math.min(numBins - 1, Math.floor((heightMap[i][j] - minH) / binSize));
        bins[binIndex]++;
      }
    }
  }

  const histogram = [];
  for (let i = 0; i < numBins; i++) {
    histogram.push({
      height: minH + i * binSize + binSize / 2,
      count: bins[i]
    });
  }
  return histogram;
}

async function saveSnapshot() {
  if (!currentParamsId) return;
  
  const stats = calculateStats();
  const flatHeightMap = [];
  for (let i = 0; i < GRID_SIZE; i++) {
    for (let j = 0; j < GRID_SIZE; j++) {
      flatHeightMap.push(heightMap[i][j]);
    }
  }
  
  const mrrData = calculateAvgMRR();
  const centerProfile = calculateCenterProfile();
  const radialProfile = calculateRadialProfile();
  const heightHistogram = calculateHeightHistogram();
  
  try {
    await fetch('/api/snapshots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        params_id: currentParamsId,
        timestamp: polishTime,
        height_map: flatHeightMap,
        avg_height: stats.avgH,
        max_height: stats.maxH,
        min_height: stats.minH,
        uniformity: stats.uniformity,
        height_range: stats.range,
        center_profile: centerProfile,
        radial_profile: radialProfile,
        height_histogram: heightHistogram,
        pad_wear_factor: padState ? padState.wearFactor : 1.0,
        total_mrr: mrrData.total,
        mechanical_mrr: mrrData.mechanical,
        chemical_mrr: mrrData.chemical,
        avg_density: calculateAvgDensity(),
        pad_roughness: padState ? padState.roughnessFactor : 1.0
      })
    });
  } catch (err) {
    console.error('保存快照失败:', err);
  }
}

function updateSliderDisplays() {
  pressureValue.textContent = params.pressure.toFixed(1);
  speedValue.textContent = params.rotationSpeed;
  kValue.textContent = params.kFactor.toFixed(1);
  if (slurryValue) slurryValue.textContent = params.slurryConcentration.toFixed(2);
  if (chemValue) chemValue.textContent = (params.chemicalMechanicalRatio * 100).toFixed(0) + '%';
}

function initColorbar() {
  if (!colorbar) return;
  
  colorbar.innerHTML = '';
  for (let i = 0; i < 20; i++) {
    const div = document.createElement('div');
    div.className = 'colorbar-segment';
    const ratio = i / 19;
    const r = Math.floor(255 * ratio);
    const g = Math.floor(255 * (1 - Math.abs(ratio - 0.5) * 2));
    const b = Math.floor(255 * (1 - ratio));
    div.style.background = `rgb(${r}, ${g}, ${b})`;
    colorbar.appendChild(div);
  }
}

pressureSlider.addEventListener('input', (e) => {
  params.pressure = parseFloat(e.target.value);
  updateSliderDisplays();
});

speedSlider.addEventListener('input', (e) => {
  params.rotationSpeed = parseInt(e.target.value);
  updateSliderDisplays();
});

kSlider.addEventListener('input', (e) => {
  params.kFactor = parseFloat(e.target.value);
  updateSliderDisplays();
});

if (slurrySlider) {
  slurrySlider.addEventListener('input', (e) => {
    params.slurryConcentration = parseFloat(e.target.value);
    updateSliderDisplays();
  });
}

if (chemSlider) {
  chemSlider.addEventListener('input', (e) => {
    params.chemicalMechanicalRatio = parseFloat(e.target.value);
    updateSliderDisplays();
  });
}

startBtn.addEventListener('click', startSimulation);
pauseBtn.addEventListener('click', pauseSimulation);
resetBtn.addEventListener('click', resetSimulation);
saveParamsBtn.addEventListener('click', saveParams);

function init() {
  initHeightMap();
  initContactMechanics();
  initColorbar();
  updateSliderDisplays();
  const stats = calculateStats();
  currentAnomalyResult = detectLocalAnomalies();
  drawWafer(true);
  drawProfile();
  if (anomalyCtx) drawAnomalyOverlay();
  updateDisplay(stats);
  loadSavedParams();
}

init();
