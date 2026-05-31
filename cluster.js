const cluster = require('cluster');
const os = require('os');
const path = require('path');

const NUM_WORKERS = Math.min(os.cpus().length, 4);

if (cluster.isPrimary) {
  console.log(`========================================`);
  console.log(`CMP Simulator Cluster - Primary Process`);
  console.log(`Master PID: ${process.pid}`);
  console.log(`Workers: ${NUM_WORKERS}`);
  console.log(`========================================\n`);

  const workers = {};
  const taskQueue = [];
  const workerStats = {};

  function spawnWorker(workerId) {
    const worker = cluster.fork({ WORKER_ID: workerId });
    
    workers[worker.process.pid] = {
      worker,
      id: workerId,
      busy: false,
      tasksCompleted: 0,
      startTime: Date.now()
    };
    
    workerStats[workerId] = {
      tasksCompleted: 0,
      tasksFailed: 0,
      avgProcessingTime: 0
    };

    worker.on('message', (msg) => {
      handleWorkerMessage(worker, msg);
    });

    worker.on('exit', (code) => {
      console.log(`[Cluster] Worker ${workerId} (PID: ${worker.process.pid}) exited with code ${code}`);
      if (code !== 0) {
        console.log(`[Cluster] Respawning worker ${workerId}...`);
        spawnWorker(workerId);
      }
    });

    return worker;
  }

  function handleWorkerMessage(worker, msg) {
    const workerInfo = workers[worker.process.pid];
    if (!workerInfo) return;

    switch (msg.type) {
      case 'task_complete':
        workerInfo.busy = false;
        workerInfo.tasksCompleted++;
        workerStats[workerInfo.id].tasksCompleted++;
        
        if (msg.processingTime) {
          const stats = workerStats[workerInfo.id];
          stats.avgProcessingTime = 
            (stats.avgProcessingTime * (stats.tasksCompleted - 1) + msg.processingTime) 
            / stats.tasksCompleted;
        }
        
        processTaskQueue();
        break;
        
      case 'task_error':
        workerInfo.busy = false;
        workerStats[workerInfo.id].tasksFailed++;
        console.error(`[Cluster] Task error on worker ${workerInfo.id}:`, msg.error);
        processTaskQueue();
        break;
        
      case 'worker_ready':
        console.log(`[Cluster] Worker ${workerInfo.id} ready (PID: ${worker.process.pid})`);
        processTaskQueue();
        break;
    }
  }

  function distributeTask(task) {
    const availableWorker = Object.values(workers).find(w => !w.busy);
    
    if (availableWorker) {
      availableWorker.busy = true;
      availableWorker.worker.send(task);
      return true;
    }
    
    taskQueue.push(task);
    return false;
  }

  function processTaskQueue() {
    while (taskQueue.length > 0) {
      const availableWorker = Object.values(workers).find(w => !w.busy);
      if (!availableWorker) break;
      
      const task = taskQueue.shift();
      availableWorker.busy = true;
      availableWorker.worker.send(task);
    }
  }

  for (let i = 0; i < NUM_WORKERS; i++) {
    spawnWorker(i);
  }

  setInterval(() => {
    const stats = {
      totalCompleted: 0,
      totalFailed: 0,
      queueLength: taskQueue.length,
      workers: []
    };
    
    Object.values(workerStats).forEach((s, i) => {
      stats.totalCompleted += s.tasksCompleted;
      stats.totalFailed += s.tasksFailed;
      stats.workers.push({
        id: i,
        completed: s.tasksCompleted,
        failed: s.tasksFailed,
        avgTime: s.avgProcessingTime.toFixed(2) + 'ms'
      });
    });
    
    console.log(`[Cluster Status] Completed: ${stats.totalCompleted}, Failed: ${stats.totalFailed}, Queue: ${stats.queueLength}`);
  }, 30000);

  module.exports = { distributeTask };

} else {
  const workerId = parseInt(process.env.WORKER_ID || '0');
  
  process.on('message', async (task) => {
    const startTime = Date.now();
    
    try {
      const result = await processTask(task);
      process.send({
        type: 'task_complete',
        taskId: task.taskId,
        result,
        processingTime: Date.now() - startTime
      });
    } catch (error) {
      process.send({
        type: 'task_error',
        taskId: task.taskId,
        error: error.message,
        processingTime: Date.now() - startTime
      });
    }
  });

  async function processTask(task) {
    switch (task.type) {
      case 'simulation':
        return require('./simulation_worker').runSimulation(task.params);
      case 'analysis':
        return require('./analysis_worker').runAnalysis(task.data);
      case 'spc_calculation':
        return require('./spc_worker').calculateSPC(task.data);
      default:
        throw new Error(`Unknown task type: ${task.type}`);
    }
  }

  process.send({ type: 'worker_ready', workerId });
}
