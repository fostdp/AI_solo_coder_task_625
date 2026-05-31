const http = require('http');
const ContactMechanics = require('./public/contact_mechanics.js');

const GRID_SIZE = 100;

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

function simulatePolishing(heightMap, pressure, rotationSpeed, kFactor, timeSteps) {
  const globalParams = ContactMechanics.createGlobalParams(pressure, rotationSpeed, kFactor);
  const slurryParams = ContactMechanics.createSlurryParams();
  const padState = ContactMechanics.createPadState();
  
  let polishTime = 0;
  const deltaTime = 0.1;
  
  for (let t = 0; t < timeSteps; t++) {
    ContactMechanics.simulatePolishingStep(
      heightMap,
      globalParams,
      slurryParams,
      padState,
      deltaTime,
      polishTime
    );
    polishTime += deltaTime;
  }
  
  return { finalStats: calculateStats(heightMap), padState };
}

function calculateAvgMRR(heightMap, pressure, rotationSpeed, kFactor) {
  const globalParams = ContactMechanics.createGlobalParams(pressure, rotationSpeed, kFactor);
  const slurryParams = ContactMechanics.createSlurryParams();
  const padState = ContactMechanics.createPadState();
  
  const result = ContactMechanics.simulatePolishingStep(
    JSON.parse(JSON.stringify(heightMap)),
    globalParams,
    slurryParams,
    padState,
    0.1,
    0
  );
  
  let totalMRR = 0;
  let count = 0;
  for (let i = 0; i < GRID_SIZE; i++) {
    for (let j = 0; j < GRID_SIZE; j++) {
      if (heightMap[i][j] > 0) {
        totalMRR += result.mrrDistribution[i][j].totalMRR;
        count++;
      }
    }
  }
  
  return count > 0 ? totalMRR / count : 0;
}

console.log('======================================================================');
console.log('晶圆CMP模拟系统 - 统一接触力学框架测试');
console.log('======================================================================\n');

console.log('=== 测试1: 图形密度变化对高低差的影响 ===');
console.log('假设: 图形密度从30%增加到70%时，经过相同抛光时间后高低差降低更快');
console.log('原理: 高密度图案区域接触压力更高，材料去除更快，平坦化效率更高\n');

const densities = [30, 40, 50, 60, 70];
const densityResults = [];
const numTrials = 5;

for (const density of densities) {
  let totalInitialRange = 0;
  let totalFinalRange = 0;
  let totalReduction = 0;
  
  for (let trial = 0; trial < numTrials; trial++) {
    const heightMap = generateHeightMapWithLayoutDensity(density);
    const initialStats = calculateStats(heightMap);
    const result = simulatePolishing(heightMap, 5.0, 60, 0.8, 50);
    
    totalInitialRange += initialStats.range;
    totalFinalRange += result.finalStats.range;
    totalReduction += (initialStats.range - result.finalStats.range) / initialStats.range;
  }
  
  const avgInitialRange = totalInitialRange / numTrials;
  const avgFinalRange = totalFinalRange / numTrials;
  const avgReductionPercent = (totalReduction / numTrials) * 100;
  
  densityResults.push({
    density,
    avgInitialRange,
    avgFinalRange,
    avgReductionPercent
  });
  
  console.log(`  密度 ${density}%: 初始高低差=${avgInitialRange.toFixed(1)}nm, 最终高低差=${avgFinalRange.toFixed(1)}nm, 平均降低=${avgReductionPercent.toFixed(1)}%`);
}
console.log('');

const lowDensity = densityResults.find(r => r.density === 30);
const midDensity = densityResults.find(r => r.density === 50);
const highDensity = densityResults.find(r => r.density === 70);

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

const avgMidReduction = (densityResults.find(r => r.density === 40).avgReductionPercent + 
                        densityResults.find(r => r.density === 50).avgReductionPercent + 
                        densityResults.find(r => r.density === 60).avgReductionPercent) / 3;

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

console.log('\n=== 测试2: 下压力变化对去除率的影响 ===');
console.log('假设: 下压力从3psi增加到7psi时，材料去除率(MRR)应线性增加');
console.log('原理: 根据Preston方程 MRR = K × P × V，MRR与压力成正比\n');

const pressureValues = [3, 4, 5, 6, 7];
const pressureResults = [];
const testHeightMap = generateHeightMapWithLayoutDensity(50);

for (const pressure of pressureValues) {
  const mrr = calculateAvgMRR(testHeightMap, pressure, 60, 0.8);
  const totalRemoval = mrr * 5;
  
  pressureResults.push({
    pressure: pressure,
    mrr: mrr * 1e6,
    totalRemoval: totalRemoval * 1e3
  });
  
  console.log(`  压力 ${pressure}kPa: MRR=${(mrr * 1e6).toFixed(3)}nm/s, 估算总去除=${(totalRemoval * 1e3).toFixed(1)}nm`);
}
console.log('');

const lowPressure = pressureResults.find(r => r.pressure === 3);
const highPressure = pressureResults.find(r => r.pressure === 7);

assert(
  highPressure.mrr > lowPressure.mrr,
  '7kPa压力下MRR > 3kPa压力下MRR',
  `${highPressure.mrr.toFixed(3)} > ${lowPressure.mrr.toFixed(3)}`,
  `${highPressure.mrr.toFixed(3)}, ${lowPressure.mrr.toFixed(3)}`
);

const mrrRatio = highPressure.mrr / lowPressure.mrr;
const expectedRatio = 7 / 3;
assert(
  Math.abs(mrrRatio - expectedRatio) / expectedRatio < 0.2,
  'MRR比例接近理论值7:3（允许20%误差）',
  `比例接近 ${expectedRatio.toFixed(2)}, 实际=${mrrRatio.toFixed(2)}`,
  `比例=${mrrRatio.toFixed(2)}`
);

let monotonicIncrease = true;
for (let i = 1; i < pressureResults.length; i++) {
  if (pressureResults[i].mrr < pressureResults[i-1].mrr * 0.99) {
    monotonicIncrease = false;
    break;
  }
}
assert(
  monotonicIncrease,
  'MRR随压力增加呈单调递增趋势（允许1%波动）',
  'MRR随压力增加而增大',
  '存在压力增加但MRR反而减小的情况'
);

console.log('\n=== 测试3: 接触力学框架核心功能 ===');
console.log('假设: 统一框架应正确实现所有物理组件的集成\n');

const testMap = generateHeightMapWithLayoutDensity(50);
const globalParams = ContactMechanics.createGlobalParams(5.0, 60, 0.8);
const slurryParams = ContactMechanics.createSlurryParams();
const padState = ContactMechanics.createPadState();

const result = ContactMechanics.simulatePolishingStep(
  JSON.parse(JSON.stringify(testMap)),
  globalParams,
  slurryParams,
  padState,
  0.1,
  0
);

assert(
  result.pressureDistribution !== undefined,
  'simulatePolishingStep返回pressureDistribution',
  '存在压力分布数据',
  result.pressureDistribution ? '存在' : '不存在'
);

assert(
  result.mrrDistribution !== undefined,
  'simulatePolishingStep返回mrrDistribution',
  '存在MRR分布数据',
  result.mrrDistribution ? '存在' : '不存在'
);

assert(
  result.densityMap !== undefined,
  'simulatePolishingStep返回densityMap',
  '存在图案密度分布数据',
  result.densityMap ? '存在' : '不存在'
);

assert(
  result.pressureDetails !== undefined,
  'simulatePolishingStep返回pressureDetails',
  '存在压力详情数据',
  result.pressureDetails ? '存在' : '不存在'
);

const sampleDetail = result.pressureDetails[50][50];
assert(
  sampleDetail.elasticFactor !== undefined,
  'pressureDetails包含elasticFactor',
  '存在弹性因子',
  sampleDetail.elasticFactor !== undefined ? '存在' : '不存在'
);

assert(
  sampleDetail.densityFactor !== undefined,
  'pressureDetails包含densityFactor',
  '存在密度因子',
  sampleDetail.densityFactor !== undefined ? '存在' : '不存在'
);

assert(
  result.mrrDistribution[50][50].mechanicalMRR !== undefined,
  'mrrDistribution包含mechanicalMRR',
  '存在机械去除分量',
  result.mrrDistribution[50][50].mechanicalMRR !== undefined ? '存在' : '不存在'
);

assert(
  result.mrrDistribution[50][50].chemicalMRR !== undefined,
  'mrrDistribution包含chemicalMRR',
  '存在化学去除分量',
  result.mrrDistribution[50][50].chemicalMRR !== undefined ? '存在' : '不存在'
);

assert(
  result.mrrDistribution[50][50].couplingFactor !== undefined,
  'mrrDistribution包含couplingFactor',
  '存在化学-机械耦合因子',
  result.mrrDistribution[50][50].couplingFactor !== undefined ? '存在' : '不存在'
);

console.log('\n=== 测试4: 抛光液浓度对去除率的影响 ===');
console.log('假设: 抛光液浓度增加时，化学去除率应相应增加\n');

const concentrations = [0.5, 1.0, 1.5, 2.0];
const concResults = [];

for (const conc of concentrations) {
  const params = ContactMechanics.createGlobalParams(5.0, 60, 0.8);
  const slurry = ContactMechanics.createSlurryParams();
  slurry.concentration = conc;
  const pad = ContactMechanics.createPadState();
  
  const res = ContactMechanics.simulatePolishingStep(
    JSON.parse(JSON.stringify(testMap)),
    params,
    slurry,
    pad,
    0.1,
    0
  );
  
  let chemicalMRR = 0;
  let count = 0;
  for (let i = 0; i < GRID_SIZE; i++) {
    for (let j = 0; j < GRID_SIZE; j++) {
      if (testMap[i][j] > 0) {
        chemicalMRR += res.mrrDistribution[i][j].chemicalMRR;
        count++;
      }
    }
  }
  
  concResults.push({
    concentration: conc,
    avgChemicalMRR: chemicalMRR / count
  });
  
  console.log(`  浓度 ${conc}: 平均化学MRR=${(chemicalMRR / count * 1e6).toFixed(4)}nm/s`);
}
console.log('');

const lowConc = concResults.find(r => r.concentration === 0.5);
const highConc = concResults.find(r => r.concentration === 2.0);

assert(
  highConc.avgChemicalMRR > lowConc.avgChemicalMRR,
  '高浓度下化学MRR > 低浓度下化学MRR',
  `2.0浓度: ${(highConc.avgChemicalMRR * 1e6).toFixed(4)} > 0.5浓度: ${(lowConc.avgChemicalMRR * 1e6).toFixed(4)}`,
  `2.0浓度: ${(highConc.avgChemicalMRR * 1e6).toFixed(4)}, 0.5浓度: ${(lowConc.avgChemicalMRR * 1e6).toFixed(4)}`
);

assert(
  highConc.avgChemicalMRR / lowConc.avgChemicalMRR > 1.2,
  '化学MRR随浓度显著增加（>20%提升）',
  `比例 > 1.2, 实际=${(highConc.avgChemicalMRR / lowConc.avgChemicalMRR).toFixed(2)}`,
  `比例=${(highConc.avgChemicalMRR / lowConc.avgChemicalMRR).toFixed(2)}`
);

console.log('\n=== 测试5: 垫磨损模型验证 ===');
console.log('假设: 抛光过程中垫磨损因子应随时间减小\n');

const wearTestMap = generateHeightMapWithLayoutDensity(50);
const wearParams = ContactMechanics.createGlobalParams(5.0, 60, 0.8);
const wearSlurry = ContactMechanics.createSlurryParams();
const wearPad = ContactMechanics.createPadState();

const initialWearFactor = wearPad.wearFactor;
const initialRoughness = wearPad.roughnessFactor;

for (let t = 0; t < 100; t++) {
  ContactMechanics.simulatePolishingStep(
    wearTestMap,
    wearParams,
    wearSlurry,
    wearPad,
    0.1,
    t * 0.1
  );
}

const finalWearFactor = wearPad.wearFactor;
const finalRoughness = wearPad.roughnessFactor;

console.log(`  初始垫磨损因子: ${initialWearFactor.toFixed(3)}`);
console.log(`  最终垫磨损因子: ${finalWearFactor.toFixed(3)}`);
console.log(`  初始粗糙度因子: ${initialRoughness.toFixed(3)}`);
console.log(`  最终粗糙度因子: ${finalRoughness.toFixed(3)}\n`);

assert(
  finalWearFactor < initialWearFactor,
  '垫磨损因子随抛光时间减小',
  `最终: ${finalWearFactor.toFixed(3)} < 初始: ${initialWearFactor.toFixed(3)}`,
  `最终: ${finalWearFactor.toFixed(3)}, 初始: ${initialWearFactor.toFixed(3)}`
);

assert(
  finalWearFactor >= 0.3,
  '垫磨损因子不低于最小值0.3',
  `>= 0.3, 实际=${finalWearFactor.toFixed(3)}`,
  `=${finalWearFactor.toFixed(3)}`
);

assert(
  finalRoughness < initialRoughness,
  '垫粗糙度随抛光时间减小',
  `最终: ${finalRoughness.toFixed(3)} < 初始: ${initialRoughness.toFixed(3)}`,
  `最终: ${finalRoughness.toFixed(3)}, 初始: ${initialRoughness.toFixed(3)}`
);

console.log('======================================================================');
console.log('测试结果汇总');
console.log('======================================================================');
console.log(`总测试数: ${testResults.passed + testResults.failed}`);
console.log(`通过: ${testResults.passed}`);
console.log(`失败: ${testResults.failed}`);
console.log('======================================================================\n');

if (testResults.failures.length > 0) {
  console.log('失败用例明细:');
  console.log('----------------------------------------------------------------------');
  testResults.failures.forEach((f, i) => {
    console.log(`${i + 1}. ${f.test}`);
    console.log(`   期望: ${f.expected}`);
    console.log(`   实际: ${f.actual}`);
    console.log('');
  });
} else {
  console.log('所有测试通过! ✓');
}

console.log('详细断言列表:');
console.log('----------------------------------------------------------------------');
testResults.assertions.forEach(a => {
  console.log(`${a.passed ? '✓' : '✗'} ${a.name}`);
});

process.exit(testResults.failed > 0 ? 1 : 0);
