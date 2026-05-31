(function(global) {
  'use strict';

const ContactMechanics = {};
  const WAFER_RADIUS_MM = 150;
  const PAD_RADIUS_MM = 200;
  
  const DEFAULT_PARAMS = {
    elasticModulus: 0.005,
    poissonRatio: 0.3,
    padHardness: 2.5,
    padElasticModulus: 50e6,
    slurryConcentration: 1.0,
    slurryPH: 7.0,
    chemicalRateFactor: 0.05,
    padWearRate: 0.0005,
    padConditioningRate: 0.0002,
    patternDensityWindow: 15,
    loadingEffectFactor: 0.15,
    prestonCoefficient: 1.0,
    chemicalMechanicalRatio: 0.3
  };

  function calculateLocalPatternDensity(heightMap, i, j, windowSize) {
    const gridSize = heightMap.length;
    const halfWindow = Math.floor(windowSize / 2);
    let sum = 0;
    let count = 0;
    const avgHeight = calculateAverageHeight(heightMap);

    for (let di = -halfWindow; di <= halfWindow; di++) {
      for (let dj = -halfWindow; dj <= halfWindow; dj++) {
        const ni = i + di;
        const nj = j + dj;
        if (ni >= 0 && ni < gridSize && nj >= 0 && nj < gridSize) {
          if (heightMap[ni][nj] > avgHeight * 0.95) {
            sum += 1;
          }
          count += 1;
        }
      }
    }
    return count > 0 ? sum / count : 0.5;
  }

  function calculateAverageHeight(heightMap) {
    let sum = 0;
    let count = 0;
    const gridSize = heightMap.length;
    for (let i = 0; i < gridSize; i++) {
      for (let j = 0; j < gridSize; j++) {
        if (heightMap[i][j] > 0) {
          sum += heightMap[i][j];
          count++;
        }
      }
    }
    return count > 0 ? sum / count : 0;
  }

  function calculatePatternDensityMap(heightMap, windowSize) {
    const gridSize = heightMap.length;
    const densityMap = [];
    for (let i = 0; i < gridSize; i++) {
      densityMap[i] = [];
      for (let j = 0; j < gridSize; j++) {
        densityMap[i][j] = calculateLocalPatternDensity(heightMap, i, j, windowSize);
      }
    }
    return densityMap;
  }

  function calculateLoadingEffect(localDensity, avgDensity, loadingFactor) {
    const densityRatio = localDensity / (avgDensity + 1e-6);
    return 1 - loadingFactor * (1 - densityRatio);
  }

  function calculateWinklerPressure(localHeight, avgHeight, elasticModulus) {
    const heightDiff = localHeight - avgHeight;
    return 1 + elasticModulus * heightDiff;
  }

  function calculateHertzContactRadius(pressure, padModulus, poissonRatio) {
    const effectiveModulus = padModulus / (1 - poissonRatio * poissonRatio);
    return Math.sqrt(pressure / effectiveModulus) * 1e-6;
  }

  function calculateContactPressure(i, j, heightMap, densityMap, globalParams, padState, padRotation) {
    const gridSize = heightMap.length;
    const centerX = gridSize / 2;
    const centerY = gridSize / 2;
    const dx = i - centerX;
    const dy = j - centerY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const maxDist = gridSize / 2;

    if (dist > maxDist * 0.95 || heightMap[i][j] <= 0) {
      return { pressure: 0, elasticFactor: 1, densityFactor: 1, padFactor: 1 };
    }

    const padCenterOffsetX = Math.cos(padRotation) * 10;
    const padCenterOffsetY = Math.sin(padRotation) * 10;
    const padDx = dx - padCenterOffsetX;
    const padDy = dy - padCenterOffsetY;
    const padDist = Math.sqrt(padDx * padDx + padDy * padDy);
    const padFactor = Math.max(0.1, 1 - padDist / (maxDist * 1.3));

    const radialFactor = 1 - 0.1 * (dist / maxDist);

    const avgHeight = calculateAverageHeight(heightMap);
    const elasticFactor = calculateWinklerPressure(heightMap[i][j], avgHeight, globalParams.elasticModulus);

    const localDensity = densityMap[i][j];
    const avgDensity = calculateAverageDensity(densityMap, heightMap);
    const densityFactor = calculateLoadingEffect(localDensity, avgDensity, globalParams.loadingEffectFactor);

    const roughnessFactor = padState.roughnessFactor;
    const conditioningFactor = padState.conditioningFactor;

    const basePressure = globalParams.appliedPressure;
    const totalPressure = basePressure * padFactor * radialFactor * 
                         Math.max(0.1, elasticFactor) * densityFactor * 
                         roughnessFactor * conditioningFactor;

    return {
      pressure: totalPressure,
      elasticFactor: Math.max(0.1, elasticFactor),
      densityFactor: densityFactor,
      padFactor: padFactor * roughnessFactor * conditioningFactor,
      localDensity: localDensity
    };
  }

  function calculateAverageDensity(densityMap, heightMap) {
    let sum = 0;
    let count = 0;
    const gridSize = densityMap.length;
    for (let i = 0; i < gridSize; i++) {
      for (let j = 0; j < gridSize; j++) {
        if (heightMap[i][j] > 0) {
          sum += densityMap[i][j];
          count++;
        }
      }
    }
    return count > 0 ? sum / count : 0.5;
  }

  function calculateSlurryChemicalRate(pressure, velocity, slurryParams, localHeight) {
    const concentrationFactor = slurryParams.concentration;
    const phFactor = 1 - 0.3 * Math.abs(slurryParams.pH - 7) / 7;
    
    const baseChemicalRate = slurryParams.chemicalRateFactor * concentrationFactor * phFactor;
    
    const pressureEnhancement = 1 + 0.2 * Math.log(pressure + 1);
    const velocityEnhancement = 1 + 0.15 * Math.sqrt(Math.max(0.01, velocity));
    
    const passivationLayer = Math.exp(-slurryParams.chemicalRateFactor * 10 * pressureEnhancement);
    
    return baseChemicalRate * pressureEnhancement * velocityEnhancement * (1 - 0.5 * passivationLayer);
  }

  function calculateMaterialRemoval(contactPressure, velocity, globalParams, slurryParams, padState, localHeight) {
    const mechanicalRemoval = globalParams.prestonCoefficient * contactPressure * velocity * padState.wearFactor;
    
    const chemicalRemoval = calculateSlurryChemicalRate(contactPressure, velocity, slurryParams, localHeight);
    
    const couplingFactor = 1 + globalParams.chemicalMechanicalRatio * 
                           Math.sqrt(contactPressure * velocity);
    
    const totalMRR = (mechanicalRemoval * (1 - globalParams.chemicalMechanicalRatio) + 
                      chemicalRemoval * globalParams.chemicalMechanicalRatio) * couplingFactor;
    
    return {
      totalMRR: totalMRR,
      mechanicalMRR: mechanicalRemoval * (1 - globalParams.chemicalMechanicalRatio),
      chemicalMRR: chemicalRemoval * globalParams.chemicalMechanicalRatio,
      couplingFactor: couplingFactor
    };
  }

  function updatePadWear(padState, pressureDistribution, deltaTime, globalParams) {
    const avgPressure = calculateAveragePressure(pressureDistribution);
    
    const wearRate = globalParams.padWearRate * avgPressure * deltaTime;
    padState.wearFactor = Math.max(0.3, padState.wearFactor - wearRate);
    
    const roughnessDecay = 0.01 * (1 - padState.wearFactor) * deltaTime;
    padState.roughnessFactor = Math.max(0.5, padState.roughnessFactor - roughnessDecay);
    
    const conditioningRate = globalParams.padConditioningRate * deltaTime;
    padState.conditioningFactor = Math.min(1.2, padState.conditioningFactor + conditioningRate * 0.1);
    padState.conditioningFactor = Math.max(0.8, padState.conditioningFactor - (1 - padState.wearFactor) * 0.001);
    
    padState.totalWear += wearRate;
    
    return padState;
  }

  function calculateAveragePressure(pressureDistribution) {
    let sum = 0;
    let count = 0;
    const gridSize = pressureDistribution.length;
    for (let i = 0; i < gridSize; i++) {
      for (let j = 0; j < gridSize; j++) {
        if (pressureDistribution[i][j] > 0) {
          sum += pressureDistribution[i][j];
          count++;
        }
      }
    }
    return count > 0 ? sum / count : 0;
  }

  function calculateVelocity(i, j, rotationSpeed, gridSize) {
    const centerX = gridSize / 2;
    const centerY = gridSize / 2;
    const dx = i - centerX;
    const dy = j - centerY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const maxDist = gridSize / 2;

    const angularVelocity = (rotationSpeed * 2 * Math.PI) / 60;
    const waferRadius = WAFER_RADIUS_MM * 1e-3;
    const radius = (dist / maxDist) * waferRadius;
    
    return angularVelocity * radius;
  }

  function createPadState() {
    return {
      wearFactor: 1.0,
      roughnessFactor: 1.0,
      conditioningFactor: 1.0,
      totalWear: 0,
      padLifeFraction: 1.0
    };
  }

  function createGlobalParams(appliedPressure, rotationSpeed, kFactor) {
    return {
      ...DEFAULT_PARAMS,
      appliedPressure: appliedPressure,
      rotationSpeed: rotationSpeed,
      prestonCoefficient: kFactor
    };
  }

  function createSlurryParams() {
    return {
      concentration: 1.0,
      pH: 7.0,
      chemicalRateFactor: 0.5
    };
  }

  function simulatePolishingStep(heightMap, globalParams, slurryParams, padState, deltaTime, polishTime) {
    const gridSize = heightMap.length;
    const padRotation = polishTime * (globalParams.rotationSpeed * 2 * Math.PI) / 60;
    
    const densityMap = calculatePatternDensityMap(heightMap, globalParams.patternDensityWindow);
    
    const pressureDistribution = [];
    const pressureDetails = [];
    
    for (let i = 0; i < gridSize; i++) {
      pressureDistribution[i] = [];
      pressureDetails[i] = [];
      for (let j = 0; j < gridSize; j++) {
        const contact = calculateContactPressure(i, j, heightMap, densityMap, globalParams, padState, padRotation);
        pressureDistribution[i][j] = contact.pressure;
        pressureDetails[i][j] = contact;
      }
    }
    
    const mrrDistribution = [];
    const MRR_SCALE_FACTOR = 0.01;
    
    for (let i = 0; i < gridSize; i++) {
      mrrDistribution[i] = [];
      for (let j = 0; j < gridSize; j++) {
        if (heightMap[i][j] > 0) {
          const velocity = calculateVelocity(i, j, globalParams.rotationSpeed, gridSize);
          const mrr = calculateMaterialRemoval(
            pressureDistribution[i][j], 
            velocity, 
            globalParams, 
            slurryParams, 
            padState,
            heightMap[i][j]
          );
          mrrDistribution[i][j] = mrr;
          
          const removal = mrr.totalMRR * deltaTime * MRR_SCALE_FACTOR;
          heightMap[i][j] = Math.max(0, heightMap[i][j] - removal);
        } else {
          mrrDistribution[i][j] = { totalMRR: 0, mechanicalMRR: 0, chemicalMRR: 0, couplingFactor: 1 };
        }
      }
    }
    
    updatePadWear(padState, pressureDistribution, deltaTime, globalParams);
    
    return {
      pressureDistribution: pressureDistribution,
      pressureDetails: pressureDetails,
      mrrDistribution: mrrDistribution,
      densityMap: densityMap
    };
  }

ContactMechanics.DEFAULT_PARAMS = DEFAULT_PARAMS;
ContactMechanics.calculateLocalPatternDensity = calculateLocalPatternDensity;
ContactMechanics.calculatePatternDensityMap = calculatePatternDensityMap;
ContactMechanics.calculateLoadingEffect = calculateLoadingEffect;
ContactMechanics.calculateWinklerPressure = calculateWinklerPressure;
ContactMechanics.calculateContactPressure = calculateContactPressure;
ContactMechanics.calculateSlurryChemicalRate = calculateSlurryChemicalRate;
ContactMechanics.calculateMaterialRemoval = calculateMaterialRemoval;
ContactMechanics.updatePadWear = updatePadWear;
ContactMechanics.calculateVelocity = calculateVelocity;
ContactMechanics.createPadState = createPadState;
ContactMechanics.createGlobalParams = createGlobalParams;
ContactMechanics.createSlurryParams = createSlurryParams;
ContactMechanics.simulatePolishingStep = simulatePolishingStep;
ContactMechanics.calculateAverageHeight = calculateAverageHeight;
ContactMechanics.calculateAveragePressure = calculateAveragePressure;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ContactMechanics;
  } else {
    global.ContactMechanics = ContactMechanics;
  }

})(typeof window !== 'undefined' ? window : global);
