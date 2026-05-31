const http = require('http');
const GRID_SIZE = 100;
const WAFER_RADIUS_MM = 150;
const ELASTIC_MODULUS = 0.05;
const PAD_WEAR_RATE = 0.008;

const testResults = {
  passed: 0,
  failed: 0,
  failures: [],
  assertions: []
};

function assert(condition, testName, expected, actual) {
  testResults.assertions.push({
    name: testName,
    passed: condition,
    expected,
    actual
  });
  
  if (condition) {
    testResults.passed++;
    console.log(`  ✓ ${testName}`);
  } else {
    testResults.failed++;
    testResults.failures.push({
      test: testName,
      expected,
      actual
    });
    console.log(`  ✗ ${testName}`);
    console.log(`    期望: ${expected}`);
    console.log(`    实际: ${actual}`);
  }
}

function generateHeightMapWithLayoutDensity(density) {
  const heightMap = [];
  const centerX = GRID_SIZE / 2;
  const centerY = GRID_SIZE / 2;
  const maxDist = GRID_SIZE / 2;
  
  const featureSize = 8 - (density / 100) * 5;
  const featureSpacing = featureSize * (1 + (1 - density / 100) * 2);
  const featureHeight = 25 + (density / 100) * 25;
  
  for (let i = 0; i < GRID_SIZE; i++) {
    heightMap[i] = [];
    for (let j = 0; j < GRID_SIZE; j++) {
      const dx = i - centerX;
      const dy = j - centerY;
      const dist = Math.sqrt(dx * dx + dy * dy) / maxDist;
      
      if (dist > 0.95) {
        heightMap[i][j] = 0;
      } else {
        let height = 480;
        const edgeEffect = Math.sin(dist * Math.PI) * 10;
        
        const gridX = Math.floor(j / featureSpacing);
        const gridY = Math.floor(i / featureSpacing);
        const localX = (j % featureSpacing) / featureSpacing;
        const localY = (i % featureSpacing) / featureSpacing;
        
        if (localX < 0.6 && localY < 0.6) {
          const gaussianX = Math.exp(-Math.pow((localX - 0.3) / 0.2, 2));
          const gaussianY = Math.exp(-Math.pow((localY - 0.3) / 0.2, 2));
          height += featureHeight * gaussianX * gaussianY;
        }
        
        const noise = (Math.random() - 0.5) * 5;
        heightMap[i][j] = height + edgeEffect + noise;
      }
    }
  }
  return heightMap;
}

function calculateStats(heightMap) {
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

function calculateContactPressure(i, j, padRotation, avgHeight, heightMap, pressure) {
  const centerX = GRID_SIZE / 2;
  const centerY = GRID_SIZE / 2;
  const dx = i - centerX;
  const dy = j - centerY;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const maxDist = GRID_SIZE / 2;

  if (dist > maxDist * 0.95) return 0;

  const padCenterOffsetX = Math.cos(padRotation) * 10;
  const padCenterOffsetY = Math.sin(padRotation) * 10;
  const padDx = dx - padCenterOffsetX;
  const padDy = dy - padCenterOffsetY;
  const padDist = Math.sqrt(padDx * padDx + padDy * padDy);
  const padFactor = Math.max(0, 1 - padDist / (maxDist * 1.3));

  const radialFactor = 1 - 0.15 * (dist / maxDist);
  const roughnessFactor = 1.0;

  const localHeight = heightMap[i][j];
  const heightDiff = localHeight - avgHeight;
  const elasticFactor = 1 + ELASTIC_MODULUS * heightDiff;

  return pressure * padFactor * radialFactor * roughnessFactor * Math.max(0.1, elasticFactor);
}

function calculateVelocity(i, j, rotationSpeed) {
  const centerX = GRID_SIZE / 2;
  const centerY = GRID_SIZE / 2;
  const dx = i - centerX;
  const dy = j - centerY;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const maxDist = GRID_SIZE / 2;

  const angularVelocity = (rotationSpeed * 2 * Math.PI) / 60;
  const waferRadius = WAFER_RADIUS_MM * 1e-3;
  const radius = (dist / maxDist) * waferRadius;
  
  return angularVelocity * radius;
}

function simulatePolishing(heightMap, pressure, rotationSpeed, kFactor, durationSeconds) {
  const dt = 0.1;
  const steps = Math.floor(durationSeconds / dt);
  let padWearFactor = 1.0;
  let polishTime = 0;
  
  for (let step = 0; step < steps; step++) {
    polishTime += dt;
    const stats = calculateStats(heightMap);
    const avgHeight = stats.avgH;
    const padRotation = polishTime * (rotationSpeed * 2 * Math.PI) / 60;
    
    for (let i = 0; i < GRID_SIZE; i++) {
      for (let j = 0; j < GRID_SIZE; j++) {
        if (heightMap[i][j] > 0) {
          const contactPressure = calculateContactPressure(i, j, padRotation, avgHeight, heightMap, pressure);
          const velocity = calculateVelocity(i, j, rotationSpeed);
          const mrr = kFactor * contactPressure * velocity * padWearFactor;
          const removal = mrr * dt;
          heightMap[i][j] = Math.max(0, heightMap[i][j] - removal);
        }
      }
    }
    
    padWearFactor = Math.max(0.3, 1 - PAD_WEAR_RATE * polishTime);
  }
  
  return calculateStats(heightMap);
}

function calculateAvgMRR(initialStats, finalStats, duration) {
  const avgHeightRemoved = initialStats.avgH - finalStats.avgH;
  return avgHeightRemoved / duration;
}

async function test1_DensityVsHeightRange() {
  console.log('\n=== 测试1: 图形密度变化对高低差的影响 ===');
  console.log('假设: 图形密度从30%增加到70%时，经过相同抛光时间后高低差降低更快');
  console.log('原理: 高密度图案区域接触压力更高，材料去除更快，平坦化效率更高\n');
  
  const densities = [30, 40, 50, 60, 70];
  const results = [];
  const numTrials = 5;
  
  for (const density of densities) {
    let totalInitialRange = 0;
    let totalFinalRange = 0;
    let totalReduction = 0;
    
    for (let trial = 0; trial < numTrials; trial++) {
      const heightMap = generateHeightMapWithLayoutDensity(density);
      const initialStats = calculateStats(heightMap);
      const finalStats = simulatePolishing(heightMap, 5.0, 60, 0.8, 15);
      
      totalInitialRange += initialStats.range;
      totalFinalRange += finalStats.range;
      totalReduction += (initialStats.range - finalStats.range) / initialStats.range;
    }
    
    const avgInitialRange = totalInitialRange / numTrials;
    const avgFinalRange = totalFinalRange / numTrials;
    const avgReduction = totalReduction / numTrials;
    
    results.push({
      density,
      avgInitialRange,
      avgFinalRange,
      avgReductionPercent: avgReduction * 100,
      normalizedReduction: avgReduction / density
    });
    
    console.log(`  密度 ${density}%: 初始高低差=${avgInitialRange.toFixed(1)}nm, ` +
                `最终高低差=${avgFinalRange.toFixed(1)}nm, ` +
                `平均降低=${(avgReduction * 100).toFixed(1)}%`);
  }
  
  console.log('');
  
  const lowDensity = results.find(r => r.density === 30);
  const midDensity = results.find(r => r.density === 50);
  const highDensity = results.find(r => r.density === 70);
  
  assert(
    highDensity.avgReductionPercent > lowDensity.avgReductionPercent,
    '70%密度高低差平均降低百分比 > 30%密度平均降低百分比',
    `70%: ${highDensity.avgReductionPercent.toFixed(1)}% > 30%: ${lowDensity.avgReductionPercent.toFixed(1)}%`,
    `70%: ${highDensity.avgReductionPercent.toFixed(1)}%, 30%: ${lowDensity.avgReductionPercent.toFixed(1)}%`
  );
  
  assert(
    highDensity.avgFinalRange < lowDensity.avgFinalRange * 1.1,
    '70%密度最终高低差接近或小于30%密度最终高低差（允许10%误差）',
    `70%: ${highDensity.avgFinalRange.toFixed(1)}nm <= 30%: ${(lowDensity.avgFinalRange * 1.1).toFixed(1)}nm`,
    `70%: ${highDensity.avgFinalRange.toFixed(1)}nm, 30%: ${lowDensity.avgFinalRange.toFixed(1)}nm`
  );
  
  const avgMidReduction = (results.find(r => r.density === 40).avgReductionPercent + 
                          results.find(r => r.density === 50).avgReductionPercent + 
                          results.find(r => r.density === 60).avgReductionPercent) / 3;
  
  assert(
    avgMidReduction > lowDensity.avgReductionPercent,
    '中密度(40-60%)平均降低百分比 > 低密度(30%)降低百分比',
    `中密度平均: ${avgMidReduction.toFixed(1)}% > 30%: ${lowDensity.avgReductionPercent.toFixed(1)}%`,
    `中密度平均: ${avgMidReduction.toFixed(1)}%, 30%: ${lowDensity.avgReductionPercent.toFixed(1)}%`
  );
  
  const linearityCheck = highDensity.avgReductionPercent / lowDensity.avgReductionPercent;
  assert(
    linearityCheck > 1.05,
    '高密度降低百分比显著高于低密度（>5%提升）',
    `比例 > 1.05, 实际=${linearityCheck.toFixed(2)}`,
    `比例=${linearityCheck.toFixed(2)}`
  );
  
  assert(
    highDensity.avgInitialRange > lowDensity.avgInitialRange,
    '高密度图案初始高低差更大（特征更密集）',
    `70%初始: ${highDensity.avgInitialRange.toFixed(1)}nm > 30%初始: ${lowDensity.avgInitialRange.toFixed(1)}nm`,
    `70%初始: ${highDensity.avgInitialRange.toFixed(1)}nm, 30%初始: ${lowDensity.avgInitialRange.toFixed(1)}nm`
  );
  
  return results;
}

async function test2_PressureVsMRR() {
  console.log('\n=== 测试2: 下压力变化对去除率的影响 ===');
  console.log('假设: 下压力从3psi增加到7psi时，材料去除率(MRR)应线性增加');
  console.log('原理: 根据Preston方程 MRR = K × P × V，MRR与压力成正比\n');
  
  const pressures = [3, 4, 5, 6, 7];
  const results = [];
  
  for (const pressure of pressures) {
    const heightMap = generateHeightMapWithLayoutDensity(50);
    const initialStats = calculateStats(heightMap);
    const finalStats = simulatePolishing(heightMap, pressure, 60, 0.8, 5);
    const mrr = calculateAvgMRR(initialStats, finalStats, 5);
    
    results.push({
      pressure,
      mrr,
      initialAvg: initialStats.avgH,
      finalAvg: finalStats.avgH,
      totalRemoved: initialStats.avgH - finalStats.avgH
    });
    
    console.log(`  压力 ${pressure}kPa: MRR=${mrr.toFixed(3)}nm/s, ` +
                `总去除量=${results[results.length-1].totalRemoved.toFixed(1)}nm`);
  }
  
  console.log('');
  
  const lowPressureResult = results.find(r => r.pressure === 3);
  const highPressureResult = results.find(r => r.pressure === 7);
  
  assert(
    highPressureResult.mrr > lowPressureResult.mrr,
    '7kPa压力下MRR > 3kPa压力下MRR',
    `7kPa: ${highPressureResult.mrr.toFixed(3)}nm/s > 3kPa: ${lowPressureResult.mrr.toFixed(3)}nm/s`,
    `7kPa: ${highPressureResult.mrr.toFixed(3)}nm/s, 3kPa: ${lowPressureResult.mrr.toFixed(3)}nm/s`
  );
  
  const mrrRatio = highPressureResult.mrr / lowPressureResult.mrr;
  const expectedRatio = 7 / 3;
  
  assert(
    Math.abs(mrrRatio - expectedRatio) / expectedRatio < 0.2,
    'MRR比例接近理论值7:3（允许20%误差）',
    `比例=${mrrRatio.toFixed(2)}, 理论值=${expectedRatio.toFixed(2)}, 误差=${((mrrRatio - expectedRatio) / expectedRatio * 100).toFixed(1)}%`,
    `比例=${mrrRatio.toFixed(2)}, 理论值=${expectedRatio.toFixed(2)}, 误差=${((mrrRatio - expectedRatio) / expectedRatio * 100).toFixed(1)}%`
  );
  
  let monotonicIncrease = true;
  for (let i = 1; i < results.length; i++) {
    if (results[i].mrr < results[i-1].mrr * 0.95) {
      monotonicIncrease = false;
      break;
    }
  }
  
  assert(
    monotonicIncrease,
    'MRR随压力增加呈单调递增趋势（允许5%波动）',
    'MRR随压力增加而增大',
    '存在压力增加但MRR反而减小的情况'
  );
  
  return results;
}

async function test3_BackendProfileData() {
  console.log('\n=== 测试3: 后端形貌数据轮廓字段验证 ===');
  console.log('假设: 后端保存的形貌快照应包含完整的定量轮廓数据\n');
  
  return new Promise((resolve) => {
    const postData = JSON.stringify({
      params_id: 1,
      timestamp: 15.5,
      height_map: Array(10000).fill(0).map((_, i) => 450 + Math.sin(i * 0.01) * 50),
      avg_height: 452.3,
      max_height: 520.1,
      min_height: 380.5,
      uniformity: 93.2,
      height_range: 139.6,
      center_profile: Array(100).fill(0).map((_, i) => ({ x: i, height: 450 + Math.sin(i * 0.1) * 30 })),
      radial_profile: Array(20).fill(0).map((_, i) => ({ radius: i * 5, avgHeight: 450 + Math.cos(i * 0.2) * 20 })),
      height_histogram: Array(20).fill(0).map((_, i) => ({ height: 380 + i * 7, count: 50 + Math.floor(Math.random() * 200) })),
      pad_wear_factor: 0.88
    });

    const options = {
      hostname: 'localhost',
      port: 3001,
      path: '/api/snapshots',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    };

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => {
        assert(res.statusCode === 200, '快照保存API返回200', '200', res.statusCode);
        
        const saveResponse = JSON.parse(data);
        const snapshotId = saveResponse.id;
        
        http.get(`http://localhost:3001/api/snapshots/1`, (res) => {
          let getdata = '';
          res.on('data', (chunk) => getdata += chunk);
          res.on('end', () => {
            assert(res.statusCode === 200, '快照查询API返回200', '200', res.statusCode);
            
            const snapshots = JSON.parse(getdata);
            assert(snapshots.length > 0, '返回至少一条快照记录', '>0', snapshots.length);
            
            if (snapshots.length > 0) {
              const snapshot = snapshots[snapshots.length - 1];
              
              const requiredFields = [
                'height_range', 'center_profile', 'radial_profile', 
                'height_histogram', 'pad_wear_factor'
              ];
              
              for (const field of requiredFields) {
                assert(
                  snapshot.hasOwnProperty(field),
                  `快照包含字段 '${field}'`,
                  `存在`,
                  snapshot.hasOwnProperty(field) ? '存在' : '缺失'
                );
              }
              
              assert(
                typeof snapshot.height_range === 'number',
                'height_range 为数值类型',
                'number',
                typeof snapshot.height_range
              );
              
              assert(
                Array.isArray(snapshot.center_profile),
                'center_profile 为数组类型',
                'Array',
                Array.isArray(snapshot.center_profile) ? 'Array' : typeof snapshot.center_profile
              );
              
              if (Array.isArray(snapshot.center_profile) && snapshot.center_profile.length > 0) {
                const firstPoint = snapshot.center_profile[0];
                assert(
                  firstPoint.hasOwnProperty('x') && firstPoint.hasOwnProperty('height'),
                  'center_profile 元素包含 x 和 height 属性',
                  '{x, height}',
                  JSON.stringify(Object.keys(firstPoint))
                );
              }
              
              assert(
                Array.isArray(snapshot.radial_profile),
                'radial_profile 为数组类型',
                'Array',
                Array.isArray(snapshot.radial_profile) ? 'Array' : typeof snapshot.radial_profile
              );
              
              assert(
                Array.isArray(snapshot.height_histogram),
                'height_histogram 为数组类型',
                'Array',
                Array.isArray(snapshot.height_histogram) ? 'Array' : typeof snapshot.height_histogram
              );
              
              assert(
                typeof snapshot.pad_wear_factor === 'number',
                'pad_wear_factor 为数值类型',
                'number',
                typeof snapshot.pad_wear_factor
              );
              
              assert(
                snapshot.pad_wear_factor >= 0.3 && snapshot.pad_wear_factor <= 1.0,
                'pad_wear_factor 在有效范围内 (0.3-1.0)',
                '0.3 ≤ factor ≤ 1.0',
                snapshot.pad_wear_factor
              );
              
              assert(
                snapshot.height_range > 0,
                'height_range 为正值',
                '> 0',
                snapshot.height_range
              );
            }
            
            resolve(snapshots);
          });
        }).on('error', (e) => {
          assert(false, '快照查询API请求成功', '成功', e.message);
          resolve(null);
        });
      });
    });

    req.on('error', (e) => {
      assert(false, '快照保存API请求成功', '成功', e.message);
      resolve(null);
    });

    req.write(postData);
    req.end();
  });
}

async function runAllTests() {
  console.log('='.repeat(70));
  console.log('晶圆CMP模拟系统 - 自动化测试套件');
  console.log('='.repeat(70));
  
  const startTime = Date.now();
  
  try {
    await test1_DensityVsHeightRange();
  } catch (e) {
    console.log(`  测试异常: ${e.message}`);
  }
  
  try {
    await test2_PressureVsMRR();
  } catch (e) {
    console.log(`  测试异常: ${e.message}`);
  }
  
  try {
    await test3_BackendProfileData();
  } catch (e) {
    console.log(`  测试异常: ${e.message}`);
  }
  
  const endTime = Date.now();
  const duration = (endTime - startTime) / 1000;
  
  console.log('\n' + '='.repeat(70));
  console.log('测试结果汇总');
  console.log('='.repeat(70));
  console.log(`总测试数: ${testResults.passed + testResults.failed}`);
  console.log(`通过: ${testResults.passed}`);
  console.log(`失败: ${testResults.failed}`);
  console.log(`耗时: ${duration.toFixed(2)}s`);
  console.log('='.repeat(70));
  
  if (testResults.failures.length > 0) {
    console.log('\n失败用例明细:');
    console.log('-'.repeat(70));
    testResults.failures.forEach((failure, index) => {
      console.log(`${index + 1}. ${failure.test}`);
      console.log(`   期望: ${failure.expected}`);
      console.log(`   实际: ${failure.actual}`);
      console.log('');
    });
  } else {
    console.log('\n所有测试通过! ✓');
  }
  
  console.log('\n详细断言列表:');
  console.log('-'.repeat(70));
  testResults.assertions.forEach((assertion, index) => {
    const status = assertion.passed ? '✓' : '✗';
    console.log(`${status} ${assertion.name}`);
  });
  
  process.exit(testResults.failed > 0 ? 1 : 0);
}

runAllTests();
