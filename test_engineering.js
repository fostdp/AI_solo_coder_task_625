const TimeSeriesDB = require('./timeseries_db');
const SPCAnalyzer = require('./spc_analyzer');
const AnomalyDetector = require('./anomaly_detector');
const path = require('path');

console.log('======================================================================');
console.log('CMP模拟系统 - 工程化功能集成测试');
console.log('======================================================================\n');

let testPassed = 0;
let testFailed = 0;
const failures = [];

function assert(condition, testName, expected, actual) {
  if (condition) {
    testPassed++;
    console.log(`  ✓ ${testName}`);
  } else {
    testFailed++;
    failures.push({ test: testName, expected, actual });
    console.log(`  ✗ ${testName}`);
    console.log(`    期望: ${expected}`);
    console.log(`    实际: ${actual}`);
  }
}

async function testTimeSeriesDB() {
  console.log('\n--- 时序数据库模块测试 ---\n');
  
  const tsDb = new TimeSeriesDB(path.join(__dirname, 'test_timeseries.db'));
  
  try {
    const id1 = await tsDb.insertTimeSeries('test_metric', 100, Date.now(), { source: 'test' });
    assert(id1 > 0, '插入时序数据成功', 'ID > 0', `ID=${id1}`);

    const id2 = await tsDb.insertTimeSeries('test_metric', 120, Date.now() + 1000);
    assert(id2 > 0, '插入第二条时序数据成功', 'ID > 0', `ID=${id2}`);

    const data = await tsDb.queryTimeSeries('test_metric');
    assert(data.length >= 2, '查询时序数据返回结果', '至少2条数据', `返回${data.length}条`);

    const stats = await tsDb.getStatistics('test_metric');
    assert(stats !== null, '获取统计数据成功', '非null', 'null');
    assert(stats.mean === 110, '统计平均值正确', '110', `${stats.mean}`);

    const morphId = await tsDb.insertMorphologySnapshot({
      params_id: 1,
      timestamp: Date.now(),
      avg_height: 500,
      height_range: 100,
      uniformity: 95,
      total_mrr: 5.5,
      mechanical_mrr: 3.3,
      chemical_mrr: 2.2,
      pad_wear: 0.95,
      pad_roughness: 0.98,
      avg_density: 50
    });
    assert(morphId > 0, '插入形貌快照成功', 'ID > 0', `ID=${morphId}`);

    const snapshots = await tsDb.queryMorphology(null, null, null, 10);
    assert(snapshots.length >= 1, '查询形貌快照成功', '至少1条', `返回${snapshots.length}条`);

    const anomalyId = await tsDb.insertAnomalyEvent({
      morphology_id: morphId,
      anomaly_type: 'high_spot',
      severity: 0.8,
      location_x: 50,
      location_y: 50,
      region_size: 15,
      description: 'Test anomaly'
    });
    assert(anomalyId > 0, '插入异常事件成功', 'ID > 0', `ID=${anomalyId}`);

    const anomalies = await tsDb.queryAnomalies();
    assert(anomalies.length >= 1, '查询异常事件成功', '至少1条', `返回${anomalies.length}条`);

    await tsDb.updateSPCControlLimits('test_metric', 130, 90, 110, 20, 5);
    const limits = await tsDb.getSPCControlLimits('test_metric');
    assert(limits !== null, 'SPC控制限保存成功', '非null', 'null');
    assert(limits.ucl === 130, 'SPC控制上限正确', '130', `${limits.ucl}`);
    assert(limits.lcl === 90, 'SPC控制下限正确', '90', `${limits.lcl}`);

  } catch (err) {
    console.error('时序数据库测试失败:', err);
  } finally {
    await tsDb.close();
  }
}

async function testSPCAnalyzer() {
  console.log('\n--- SPC统计过程控制模块测试 ---\n');
  
  const spc = new SPCAnalyzer();
  
  const testData = [];
  for (let i = 0; i < 30; i++) {
    testData.push(100 + Math.random() * 20 - 10);
  }
  
  const limits = spc.calculateControlLimits(testData, 'mrr');
  assert(limits !== null, '计算控制限成功', '非null', 'null');
  assert(limits.ucl > limits.lcl, '控制上限 > 控制下限', 'UCL > LCL', `UCL=${limits.ucl.toFixed(2)}, LCL=${limits.lcl.toFixed(2)}`);

  const normalResult = spc.checkPoint(100, 'mrr');
  assert(normalResult.status === 'normal', '正常值检测为正常', 'normal', `${normalResult.status}`);

  const criticalResult = spc.checkPoint(9999, 'mrr');
  assert(criticalResult.status === 'critical', '极端值检测为critical', 'critical', `${criticalResult.status}`);

  const capability = spc.analyzeProcessCapability(testData, { upper: 130, lower: 90 });
  assert(capability !== null, '过程能力分析成功', '非null', 'null');
  assert(capability.cpk > 0, 'CPK > 0', '> 0', `${capability.cpk.toFixed(2)}`);

  const report = spc.generateSPCReport('mrr', testData);
  assert(report !== null, '生成SPC报告成功', '非null', 'null');
  assert(report.totalPoints === 30, '报告包含所有数据点', '30', `${report.totalPoints}`);

  const historicalData = [];
  for (let i = 0; i < 50; i++) {
    historicalData.push(100 + Math.sin(i * 0.3) * 5);
  }
  
  const histLimits = spc.calculateControlLimits(historicalData, 'temperature');
  assert(histLimits !== null, '历史数据控制限计算成功', '非null', 'null');

  for (let i = 0; i < 20; i++) {
    spc.checkPoint(100 + Math.random() * 10 - 5, 'temperature');
  }

  const tempLimits = spc.controlLimits['temperature'];
  assert(tempLimits !== null, '温度控制限已更新', '非null', 'null');
}

async function testAnomalyDetector() {
  console.log('\n--- 异常区域检测模块测试 ---\n');
  
  const detector = new AnomalyDetector({ gridSize: 50 });
  
  const heightMap = [];
  const centerX = 25;
  const centerY = 25;
  
  for (let i = 0; i < 50; i++) {
    heightMap[i] = [];
    for (let j = 0; j < 50; j++) {
      const dist = Math.sqrt(Math.pow(i - centerX, 2) + Math.pow(j - centerY, 2));
      if (dist > 24) {
        heightMap[i][j] = 0;
      } else {
        heightMap[i][j] = 500 + Math.sin(i * 0.3) * Math.cos(j * 0.3) * 20;
      }
    }
  }
  
  heightMap[20][20] = 800;
  heightMap[30][30] = 200;
  
  const result = detector.analyze(heightMap);
  
  assert(result !== null, '异常检测分析成功', '非null', 'null');
  assert(result.globalStats !== null, '全局统计计算成功', '非null', 'null');
  assert(result.globalAnomalies.length > 0, '检测到全局异常', '> 0', `${result.globalAnomalies.length}`);
  assert(result.anomalyMask !== null, '生成异常掩码成功', '非null', 'null');
  assert(result.summary !== null, '生成摘要成功', '非null', 'null');
  assert(result.summary.totalAnomalies > 0, '总异常数 > 0', '> 0', `${result.summary.totalAnomalies}`);
  
  const anomalyTypes = new Set(result.allAnomalies.map(a => a.type));
  assert(anomalyTypes.has('high_spot'), '检测到高点异常', '存在', '不存在');
  assert(anomalyTypes.has('low_spot'), '检测到低点异常', '存在', '不存在');

  const detector2 = new AnomalyDetector({ gridSize: 50 });
  const uniformMap = [];
  for (let i = 0; i < 50; i++) {
    uniformMap[i] = [];
    for (let j = 0; j < 50; j++) {
      uniformMap[i][j] = 500;
    }
  }
  
  const uniformResult = detector2.analyze(uniformMap);
  assert(uniformResult.summary.totalAnomalies === 0, '均匀表面无异常', '0', `${uniformResult.summary.totalAnomalies}`);
}

async function runAllTests() {
  try {
    await testTimeSeriesDB();
    await testSPCAnalyzer();
    await testAnomalyDetector();

    console.log('\n======================================================================');
    console.log('测试结果汇总');
    console.log('======================================================================');
    console.log(`总测试数: ${testPassed + testFailed}`);
    console.log(`通过: ${testPassed}`);
    console.log(`失败: ${testFailed}`);
    console.log('======================================================================\n');

    if (failures.length > 0) {
      console.log('失败用例明细:');
      console.log('----------------------------------------------------------------------');
      failures.forEach((f, i) => {
        console.log(`${i + 1}. ${f.test}`);
        console.log(`   期望: ${f.expected}`);
        console.log(`   实际: ${f.actual}`);
        console.log('');
      });
    } else {
      console.log('所有工程化功能测试通过! ✓');
    }

    process.exit(testFailed > 0 ? 1 : 0);
  } catch (err) {
    console.error('测试执行失败:', err);
    process.exit(1);
  }
}

runAllTests();
