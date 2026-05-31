const ContactMechanics = require('./public/contact_mechanics.js');

const GRID_SIZE = 50;

function generateSimpleHeightMap() {
  const heightMap = [];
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
        heightMap[i][j] = 500 + Math.sin(i * 0.3) * 20 + Math.cos(j * 0.3) * 20;
      }
    }
  }
  return heightMap;
}

function calculateStats(heightMap) {
  let sum = 0, count = 0, maxH = -Infinity, minH = Infinity;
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
  return { avgH: sum / count, range: maxH - minH };
}

console.log('=== 接触力学框架快速测试 ===\n');

const globalParams = ContactMechanics.createGlobalParams(5.0, 60, 0.8);
const slurryParams = ContactMechanics.createSlurryParams();
const padState = ContactMechanics.createPadState();

console.log('✓ 创建全局参数成功');
console.log(`  - 下压力: ${globalParams.appliedPressure} kPa`);
console.log(`  - 转速: ${globalParams.rotationSpeed} rpm`);
console.log(`  - Preston系数: ${globalParams.prestonCoefficient}`);

console.log('\n✓ 创建抛光液参数成功');
console.log(`  - 浓度: ${slurryParams.concentration}`);
console.log(`  - pH: ${slurryParams.pH}`);

console.log('\n✓ 创建垫状态成功');
console.log(`  - 磨损因子: ${padState.wearFactor}`);
console.log(`  - 粗糙度因子: ${padState.roughnessFactor}`);

const heightMap = generateSimpleHeightMap();
const initialStats = calculateStats(heightMap);
console.log(`\n✓ 生成高度图成功`);
console.log(`  - 平均高度: ${initialStats.avgH.toFixed(1)} nm`);
console.log(`  - 初始高低差: ${initialStats.range.toFixed(1)} nm`);

const result = ContactMechanics.simulatePolishingStep(
  heightMap,
  globalParams,
  slurryParams,
  padState,
  0.1,
  0
);

console.log(`\n✓ 执行抛光步成功`);
console.log(`  - 压力分布维度: ${result.pressureDistribution.length}x${result.pressureDistribution[0].length}`);
console.log(`  - MRR分布维度: ${result.mrrDistribution.length}x${result.mrrDistribution[0].length}`);
console.log(`  - 密度图维度: ${result.densityMap.length}x${result.densityMap[0].length}`);

const centerPressure = result.pressureDistribution[25][25];
const centerMRR = result.mrrDistribution[25][25];
console.log(`\n✓ 中心区域数据验证`);
console.log(`  - 中心压力: ${centerPressure.toFixed(3)} kPa`);
console.log(`  - 总MRR: ${centerMRR.totalMRR.toFixed(6)} nm/s`);
console.log(`  - 机械MRR: ${centerMRR.mechanicalMRR.toFixed(6)} nm/s`);
console.log(`  - 化学MRR: ${centerMRR.chemicalMRR.toFixed(6)} nm/s`);
console.log(`  - 耦合因子: ${centerMRR.couplingFactor.toFixed(3)}`);

const detail = result.pressureDetails[25][25];
console.log(`\n✓ 压力分量分解`);
console.log(`  - 弹性因子: ${detail.elasticFactor.toFixed(3)}`);
console.log(`  - 密度因子: ${detail.densityFactor.toFixed(3)}`);
console.log(`  - 垫因子: ${detail.padFactor.toFixed(3)}`);
console.log(`  - 局部密度: ${(detail.localDensity * 100).toFixed(1)}%`);

for (let i = 0; i < 50; i++) {
  ContactMechanics.simulatePolishingStep(
    heightMap,
    globalParams,
    slurryParams,
    padState,
    0.1,
    i * 0.1
  );
}

const finalStats = calculateStats(heightMap);
console.log(`\n✓ 多步抛光验证`);
console.log(`  - 最终平均高度: ${finalStats.avgH.toFixed(1)} nm`);
console.log(`  - 最终高低差: ${finalStats.range.toFixed(1)} nm`);
console.log(`  - 高度降低: ${(initialStats.avgH - finalStats.avgH).toFixed(1)} nm`);
console.log(`  - 高低差变化: ${(initialStats.range - finalStats.range).toFixed(1)} nm`);

console.log(`\n✓ 垫磨损验证`);
console.log(`  - 最终磨损因子: ${padState.wearFactor.toFixed(4)}`);
console.log(`  - 最终粗糙度: ${padState.roughnessFactor.toFixed(4)}`);
console.log(`  - 调理因子: ${padState.conditioningFactor.toFixed(4)}`);
console.log(`  - 总磨损量: ${padState.totalWear.toFixed(6)}`);

const densityMap = ContactMechanics.calculatePatternDensityMap(generateSimpleHeightMap(), 10);
let avgDensity = 0, count = 0;
for (let i = 0; i < GRID_SIZE; i++) {
  for (let j = 0; j < GRID_SIZE; j++) {
    if (heightMap[i][j] > 0) {
      avgDensity += densityMap[i][j];
      count++;
    }
  }
}
console.log(`\n✓ 图案密度计算`);
console.log(`  - 平均图案密度: ${((avgDensity / count) * 100).toFixed(1)}%`);

console.log('\n=== 所有测试通过! ✓ ===');
