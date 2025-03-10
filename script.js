import { createNoise2D } from 'https://cdn.skypack.dev/simplex-noise@4.0.0';

// Setup simulation constants
const GRID_SIZE = 8;
const DIRT_COLS = Math.floor(800 / GRID_SIZE);
const DIRT_ROWS = Math.floor(600 / GRID_SIZE);
const MAX_ANTS = 75;
const QUEEN_SIZE = 3;
const WORKER_SIZE = 2;
const INITIAL_FOOD = 5;
const DAY_DURATION = 20000; // ms per day

// Get canvas elements and contexts
const dirtCanvas = document.getElementById('dirtLayer');
const antCanvas = document.getElementById('antLayer');
const pheromoneCanvas = document.getElementById('pheromoneLayer');
const dirtCtx = dirtCanvas.getContext('2d');
const antCtx = antCanvas.getContext('2d');
const pheromoneCtx = pheromoneCanvas.getContext('2d');

// UI elements
const playPauseBtn = document.getElementById('playPauseBtn');
const speedSlider = document.getElementById('speedSlider');
const addFoodBtn = document.getElementById('addFoodBtn');
const togglePheromonesBtn = document.getElementById('togglePheromones');
const resetBtn = document.getElementById('resetBtn');
const antCountEl = document.getElementById('antCount');
const foodCountEl = document.getElementById('foodCount');
const colonyAgeEl = document.getElementById('colonyAge');

// Simulation state
let simulationRunning = true;
let simulationSpeed = parseInt(speedSlider.value);
let showPheromones = false;
let foodPlacementMode = false;
let mousePos = { x: 0, y: 0 };
let dirt = [];
let ants = [];
let food = [];
let pheromones = [];
let queen = null;
let colonyStartTime = Date.now();
let lastFrameTime = 0;
let colonyAge = 0;

// Initialize noise for natural terrain generation
const noise2D = createNoise2D();

// Colors and gradients
const SURFACE_COLOR = '#E2C992';
const DEEP_COLOR = '#8B4513';
const FOOD_COLOR = '#6B8E23';

// Pheromone types
const PHEROMONE_TYPES = {
    FOOD: { color: 'rgba(0, 255, 0, 0.1)', decay: 0.995 },
    HOME: { color: 'rgba(0, 0, 255, 0.1)', decay: 0.997 },
    EXCAVATION: { color: 'rgba(255, 255, 0, 0.1)', decay: 0.996 },
    DANGER: { color: 'rgba(255, 0, 0, 0.1)', decay: 0.99 }
};

// Utility functions
function lerp(a, b, t) {
    return a + (b - a) * t;
}

function hexToRgb(hex) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return { r, g, b };
}

function rgbToHex(r, g, b) {
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}

function lerpColor(color1, color2, t) {
    const rgb1 = hexToRgb(color1);
    const rgb2 = hexToRgb(color2);
    
    const r = Math.round(lerp(rgb1.r, rgb2.r, t));
    const g = Math.round(lerp(rgb1.g, rgb2.g, t));
    const b = Math.round(lerp(rgb1.b, rgb2.b, t));
    
    return rgbToHex(r, g, b);
}

function distance(a, b) {
    return Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2));
}

function getRandomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

// Create and initialize a dirt unit
function createDirtUnit(col, row) {
    // Generate depth-based color
    const depthRatio = row / DIRT_ROWS;
    const baseColor = lerpColor(SURFACE_COLOR, DEEP_COLOR, depthRatio);
    
    // Add some noise to the color
    const colorNoise = noise2D(col * 0.1, row * 0.1) * 0.1;
    const adjustedDepth = Math.max(0, Math.min(1, depthRatio + colorNoise));
    const color = lerpColor(SURFACE_COLOR, DEEP_COLOR, adjustedDepth);
    
    return {
        col,
        row,
        x: col * GRID_SIZE,
        y: row * GRID_SIZE,
        originalColor: color,
        currentColor: color,
        state: 'placed', // 'placed', 'carried', 'deposited'
        stability: (row < 5) ? 0.5 : 1.0 // Surface dirt is less stable
    };
}

// Initialize dirt grid
function initializeDirt() {
    dirt = [];
    
    // Create surface irregularity
    const surfaceHeight = [];
    for (let col = 0; col < DIRT_COLS; col++) {
        // Generate a wavy surface
        const surfaceNoise = noise2D(col * 0.1, 0) * 3;
        surfaceHeight[col] = Math.max(2, Math.floor(5 + surfaceNoise));
    }
    
    // Fill the grid with dirt
    for (let row = 0; row < DIRT_ROWS; row++) {
        for (let col = 0; col < DIRT_COLS; col++) {
            if (row >= surfaceHeight[col]) {
                dirt.push(createDirtUnit(col, row));
            }
        }
    }
}

// Create a new ant
function createAnt(x, y, isQueen = false) {
    return {
        x,
        y,
        size: isQueen ? QUEEN_SIZE : WORKER_SIZE,
        direction: Math.random() * Math.PI * 2,
        speed: isQueen ? 0.2 : 1,
        energy: isQueen ? 100 : 50 + Math.random() * 50,
        task: isQueen ? 'queen' : 'explore',
        isQueen,
        color: isQueen ? '#FF4500' : '#8B4513',
        age: 0,
        carryingDirt: null,
        carryingFood: null,
        lastPheromoneTime: 0,
        memoryPath: []
    };
}

// Create a food particle
function createFood(x, y, amount = 50) {
    return {
        x,
        y,
        amount,
        size: Math.sqrt(amount) * 0.5,
        color: FOOD_COLOR
    };
}

// Create a pheromone
function createPheromone(x, y, type, strength = 1) {
    return {
        x,
        y,
        type,
        strength,
        age: 0
    };
}

// Initialize ants, including the queen
function initializeAnts() {
    ants = [];
    
    // Find suitable location for the initial chamber
    const chamberX = dirtCanvas.width / 2;
    const chamberY = 100; // Near the surface
    
    // Create the queen
    queen = createAnt(chamberX, chamberY, true);
    ants.push(queen);
    
    // Create initial worker ants
    for (let i = 0; i < 10; i++) {
        const angle = Math.random() * Math.PI * 2;
        const distance = 10 + Math.random() * 10;
        ants.push(createAnt(
            chamberX + Math.cos(angle) * distance,
            chamberY + Math.sin(angle) * distance
        ));
    }
    
    updateAntCount();
}

// Initialize food
function initializeFood() {
    food = [];
    
    // Add some initial food near the surface
    for (let i = 0; i < INITIAL_FOOD; i++) {
        const x = Math.random() * dirtCanvas.width;
        const y = 30 + Math.random() * 40;
        food.push(createFood(x, y, 30 + Math.random() * 20));
    }
    
    updateFoodCount();
}

// Initialize the entire simulation
function initializeSimulation() {
    colonyStartTime = Date.now();
    colonyAge = 0;
    
    initializeDirt();
    initializeAnts();
    initializeFood();
    pheromones = [];
    
    renderDirt();
    renderAnts();
    updateStats();
}

// Rendering functions
function renderDirt() {
    dirtCtx.clearRect(0, 0, dirtCanvas.width, dirtCanvas.height);
    
    // First render the sky
    const skyGradient = dirtCtx.createLinearGradient(0, 0, 0, 100);
    skyGradient.addColorStop(0, '#87CEEB');
    skyGradient.addColorStop(1, '#E0F7FF');
    dirtCtx.fillStyle = skyGradient;
    dirtCtx.fillRect(0, 0, dirtCanvas.width, dirtCanvas.height);
    
    // Then render all dirt units
    for (const unit of dirt) {
        if (unit.state === 'placed' || unit.state === 'deposited') {
            dirtCtx.fillStyle = unit.currentColor;
            dirtCtx.fillRect(unit.x, unit.y, GRID_SIZE, GRID_SIZE);
        }
    }
}

function renderAnts() {
    antCtx.clearRect(0, 0, antCanvas.width, antCanvas.height);
    
    // Render food
    for (const f of food) {
        antCtx.fillStyle = f.color;
        antCtx.beginPath();
        antCtx.arc(f.x, f.y, f.size, 0, Math.PI * 2);
        antCtx.fill();
    }
    
    // Render ants
    for (const ant of ants) {
        // Draw ant body
        antCtx.fillStyle = ant.color;
        antCtx.beginPath();
        antCtx.ellipse(
            ant.x, 
            ant.y, 
            ant.size * 1.5, 
            ant.size, 
            ant.direction, 
            0, 
            Math.PI * 2
        );
        antCtx.fill();
        
        // Draw head direction
        const headX = ant.x + Math.cos(ant.direction) * ant.size * 1.2;
        const headY = ant.y + Math.sin(ant.direction) * ant.size * 1.2;
        antCtx.beginPath();
        antCtx.arc(headX, headY, ant.size * 0.6, 0, Math.PI * 2);
        antCtx.fill();
        
        // Draw legs
        antCtx.strokeStyle = ant.color;
        antCtx.lineWidth = 0.5;
        
        for (let i = 0; i < 3; i++) {
            // Right legs
            const legAngle1 = ant.direction + Math.PI / 4 + (i * Math.PI / 6);
            antCtx.beginPath();
            antCtx.moveTo(ant.x, ant.y);
            antCtx.lineTo(
                ant.x + Math.cos(legAngle1) * ant.size * 2,
                ant.y + Math.sin(legAngle1) * ant.size * 2
            );
            antCtx.stroke();
            
            // Left legs
            const legAngle2 = ant.direction - Math.PI / 4 - (i * Math.PI / 6);
            antCtx.beginPath();
            antCtx.moveTo(ant.x, ant.y);
            antCtx.lineTo(
                ant.x + Math.cos(legAngle2) * ant.size * 2,
                ant.y + Math.sin(legAngle2) * ant.size * 2
            );
            antCtx.stroke();
        }
        
        // Draw carried dirt or food
        if (ant.carryingDirt) {
            antCtx.fillStyle = ant.carryingDirt.originalColor;
            antCtx.fillRect(
                ant.x - GRID_SIZE/3, 
                ant.y - ant.size * 1.5, 
                GRID_SIZE/1.5, 
                GRID_SIZE/1.5
            );
        } else if (ant.carryingFood) {
            antCtx.fillStyle = FOOD_COLOR;
            antCtx.beginPath();
            antCtx.arc(ant.x, ant.y - ant.size, ant.size * 0.7, 0, Math.PI * 2);
            antCtx.fill();
        }
        
        // Add a crown for the queen
        if (ant.isQueen) {
            antCtx.fillStyle = '#FFD700';
            antCtx.beginPath();
            antCtx.moveTo(ant.x - ant.size, ant.y - ant.size * 1.5);
            antCtx.lineTo(ant.x + ant.size, ant.y - ant.size * 1.5);
            antCtx.lineTo(ant.x + ant.size * 0.7, ant.y - ant.size * 2.5);
            antCtx.lineTo(ant.x, ant.y - ant.size * 1.8);
            antCtx.lineTo(ant.x - ant.size * 0.7, ant.y - ant.size * 2.5);
            antCtx.closePath();
            antCtx.fill();
        }
    }
}

function renderPheromones() {
    if (!showPheromones) {
        pheromoneCtx.clearRect(0, 0, pheromoneCanvas.width, pheromoneCanvas.height);
        return;
    }
    
    pheromoneCtx.clearRect(0, 0, pheromoneCanvas.width, pheromoneCanvas.height);
    
    for (const p of pheromones) {
        const type = PHEROMONE_TYPES[p.type];
        pheromoneCtx.fillStyle = type.color.replace('0.1', p.strength.toFixed(1));
        pheromoneCtx.beginPath();
        pheromoneCtx.arc(p.x, p.y, 3, 0, Math.PI * 2);
        pheromoneCtx.fill();
    }
}

// Update functions for simulation logic
function updateDirt(deltaTime) {
    // Check for gravity/falling dirt
    const dirtsToUpdate = dirt.filter(d => 
        d.state === 'placed' && d.row > 0 && d.stability < 1 && Math.random() < 0.01 * deltaTime
    );
    
    for (const unit of dirtsToUpdate) {
        // Check if there's no dirt below
        const dirtBelow = dirt.find(d => 
            d.state === 'placed' && 
            d.col === unit.col && 
            d.row === unit.row + 1
        );
        
        if (!dirtBelow) {
            // Apply gravity - move dirt down
            unit.row += 1;
            unit.y += GRID_SIZE;
            
            // Increase stability in new position
            unit.stability = Math.min(1, unit.stability + 0.1);
        }
        
        // Check for sideways collapse for unstable dirt
        if (unit.stability < 0.7 && Math.random() < 0.2) {
            const leftDirt = dirt.find(d => 
                d.state === 'placed' && 
                d.col === unit.col - 1 && 
                d.row === unit.row
            );
            
            const rightDirt = dirt.find(d => 
                d.state === 'placed' && 
                d.col === unit.col + 1 && 
                d.row === unit.row
            );
            
            // If there's a gap to the left or right, shift horizontally
            if (!leftDirt && Math.random() < 0.5) {
                unit.col -= 1;
                unit.x -= GRID_SIZE;
            } else if (!rightDirt) {
                unit.col += 1;
                unit.x += GRID_SIZE;
            }
        }
    }
    
    if (dirtsToUpdate.length > 0) {
        renderDirt();
    }
}

function updateAnts(deltaTime) {
    for (const ant of ants) {
        // Age the ant
        ant.age += deltaTime;
        
        // Decrease energy
        ant.energy -= 0.1 * deltaTime;
        
        // Queen specific behavior
        if (ant.isQueen) {
            handleQueenBehavior(ant, deltaTime);
            continue;
        }
        
        // Handle behavior based on current task
        switch(ant.task) {
            case 'explore':
                handleExploration(ant, deltaTime);
                break;
            case 'excavate':
                handleExcavation(ant, deltaTime);
                break;
            case 'collect_food':
                handleFoodCollection(ant, deltaTime);
                break;
            case 'return_to_queen':
                handleReturnToQueen(ant, deltaTime);
                break;
            default:
                ant.task = 'explore';
        }
        
        // Check for collisions and adjust position
        handleCollisions(ant);
        
        // Drop pheromones occasionally
        if (Date.now() - ant.lastPheromoneTime > 500) {
            if (ant.task === 'return_to_queen' && ant.carryingFood) {
                pheromones.push(createPheromone(ant.x, ant.y, 'FOOD', 0.8));
            } else if (ant.task === 'collect_food') {
                pheromones.push(createPheromone(ant.x, ant.y, 'HOME', 0.6));
            } else if (ant.task === 'excavate') {
                pheromones.push(createPheromone(ant.x, ant.y, 'EXCAVATION', 0.5));
            }
            
            ant.lastPheromoneTime = Date.now();
        }
        
        // Handle death if energy depleted
        if (ant.energy <= 0 && !ant.isQueen) {
            ant.task = 'dead';
            setTimeout(() => {
                ants = ants.filter(a => a !== ant);
                updateAntCount();
            }, 1000);
        }
    }
    
    // Update pheromones - decay and remove weak ones
    pheromones.forEach(p => {
        p.strength *= PHEROMONE_TYPES[p.type].decay;
        p.age += deltaTime;
    });
    
    pheromones = pheromones.filter(p => p.strength > 0.05 && p.age < 60);
    
    renderAnts();
    renderPheromones();
}

function updateFood(deltaTime) {
    // Remove depleted food
    food = food.filter(f => f.amount > 0);
    
    // Occasionally add new food near the surface (plant growth simulation)
    if (Math.random() < 0.002 * deltaTime) {
        const x = Math.random() * dirtCanvas.width;
        food.push(createFood(x, 20 + Math.random() * 30, 20 + Math.random() * 30));
        updateFoodCount();
    }
}

function updateStats() {
    // Calculate colony age in days
    colonyAge = Math.floor((Date.now() - colonyStartTime) / DAY_DURATION);
    colonyAgeEl.textContent = colonyAge;
    
    // Update food count
    updateFoodCount();
    
    // Update ant count
    updateAntCount();
}

function updateFoodCount() {
    const totalFood = food.reduce((sum, f) => sum + f.amount, 0);
    foodCountEl.textContent = Math.floor(totalFood);
}

function updateAntCount() {
    antCountEl.textContent = ants.length;
}

// Ant behavior functions
function handleQueenBehavior(queen, deltaTime) {
    // The queen mostly stays in place, occasionally moving slightly
    if (Math.random() < 0.1 * deltaTime) {
        queen.direction += (Math.random() - 0.5) * Math.PI / 4;
        queen.x += Math.cos(queen.direction) * queen.speed * 0.5;
        queen.y += Math.sin(queen.direction) * queen.speed * 0.5;
    }
    
    // Create new ants if there's enough food and colony isn't at max capacity
    if (queen.energy > 70 && ants.length < MAX_ANTS && Math.random() < 0.01 * deltaTime) {
        const newAnt = createAnt(queen.x, queen.y);
        ants.push(newAnt);
        queen.energy -= 10;
        updateAntCount();
    }
    
    // Small random movement
    handleCollisions(queen);
}

function handleExploration(ant, deltaTime) {
    // Random direction changes
    if (Math.random() < 0.05 * deltaTime) {
        ant.direction += (Math.random() - 0.5) * Math.PI / 2;
    }
    
    // Follow pheromones if they exist
    const nearbyPheromones = pheromones.filter(p => 
        distance(p, ant) < 30 && 
        (p.type === 'EXCAVATION' || p.type === 'FOOD')
    );
    
    if (nearbyPheromones.length > 0 && Math.random() < 0.2) {
        const pheromone = nearbyPheromones[Math.floor(Math.random() * nearbyPheromones.length)];
        const angleToTarget = Math.atan2(pheromone.y - ant.y, pheromone.x - ant.x);
        ant.direction = lerp(ant.direction, angleToTarget, 0.3);
        
        // Switch to appropriate task if following pheromones
        if (pheromone.type === 'FOOD' && Math.random() < 0.2) {
            ant.task = 'collect_food';
        } else if (pheromone.type === 'EXCAVATION' && Math.random() < 0.3) {
            ant.task = 'excavate';
        }
    }
    
    // Check for nearby food
    const nearbyFood = food.find(f => distance(f, ant) < 20);
    if (nearbyFood && Math.random() < 0.5) {
        ant.task = 'collect_food';
        return;
    }
    
    // Occasionally switch to excavation
    if (Math.random() < 0.01 * deltaTime) {
        ant.task = 'excavate';
        return;
    }
    
    // Move in current direction
    ant.x += Math.cos(ant.direction) * ant.speed * deltaTime;
    ant.y += Math.sin(ant.direction) * ant.speed * deltaTime;
    
    // Keep ants within bounds
    if (ant.x < 0 || ant.x > antCanvas.width || ant.y < 0 || ant.y > antCanvas.height) {
        ant.direction += Math.PI;
    }
}

function handleExcavation(ant, deltaTime) {
    // If not carrying dirt, look for dirt to dig
    if (!ant.carryingDirt) {
        // Find nearby dirt units
        const gridX = Math.floor(ant.x / GRID_SIZE);
        const gridY = Math.floor(ant.y / GRID_SIZE);
        
        const nearbyDirt = dirt.filter(d => 
            d.state === 'placed' && 
            Math.abs(d.col - gridX) <= 1 && 
            Math.abs(d.row - gridY) <= 1
        );
        
        if (nearbyDirt.length > 0) {
            // Choose a dirt unit to excavate (prefer sides and below)
            let excavationCandidates = nearbyDirt.filter(d => d.row >= gridY);
            
            if (excavationCandidates.length === 0) {
                excavationCandidates = nearbyDirt;
            }
            
            // Avoid digging straight up (could cause cave-ins)
            const validCandidates = excavationCandidates.filter(d => !(d.row < gridY - 1));
            
            if (validCandidates.length > 0 && Math.random() < 0.1 * deltaTime) {
                const dirtToExcavate = validCandidates[Math.floor(Math.random() * validCandidates.length)];
                
                // Excavate the dirt
                dirtToExcavate.state = 'carried';
                ant.carryingDirt = dirtToExcavate;
                ant.energy -= 5; // Excavation takes energy
                
                // Leave excavation pheromone
                pheromones.push(createPheromone(ant.x, ant.y, 'EXCAVATION', 1.0));
                
                // Switch to returning to surface
                ant.task = 'return_to_queen';
                ant.memoryPath = [];
                
                // Remove the dirt unit from the grid
                renderDirt();
            } else {
                // Keep digging in the current area
                const targetX = ant.x + Math.cos(ant.direction) * ant.speed * deltaTime;
                const targetY = ant.y + Math.sin(ant.direction) * ant.speed * deltaTime;
                
                // If there's dirt in the way, adjust direction
                const dirtInWay = dirt.find(d => 
                    d.state === 'placed' && 
                    Math.abs(d.x - targetX) < GRID_SIZE && 
                    Math.abs(d.y - targetY) < GRID_SIZE
                );
                
                if (dirtInWay) {
                    // Adjust direction to face the dirt
                    const angleToTarget = Math.atan2(dirtInWay.y - ant.y, dirtInWay.x - ant.x);
                    ant.direction = lerp(ant.direction, angleToTarget, 0.3);
                } else if (Math.random() < 0.05) {
                    // Occasionally change direction
                    ant.direction += (Math.random() - 0.5) * Math.PI / 2;
                }
                
                ant.x += Math.cos(ant.direction) * ant.speed * deltaTime * 0.7;
                ant.y += Math.sin(ant.direction) * ant.speed * deltaTime * 0.7;
            }
        } else {
            // No nearby dirt, move randomly
            ant.direction += (Math.random() - 0.5) * Math.PI / 4;
            ant.x += Math.cos(ant.direction) * ant.speed * deltaTime;
            ant.y += Math.sin(ant.direction) * ant.speed * deltaTime;
            
            // Switch back to exploration if no dirt found for a while
            if (Math.random() < 0.01 * deltaTime) {
                ant.task = 'explore';
            }
        }
    } else {
        // Already carrying dirt, should switch to return to queen
        ant.task = 'return_to_queen';
    }
}

function handleFoodCollection(ant, deltaTime) {
    // If already carrying food, return to queen
    if (ant.carryingFood) {
        ant.task = 'return_to_queen';
        return;
    }
    
    // Look for nearby food
    const nearbyFoodItems = food.filter(f => distance(f, ant) < 15);
    
    if (nearbyFoodItems.length > 0) {
        // Move toward the closest food
        const closestFood = nearbyFoodItems.reduce((closest, current) => 
            distance(current, ant) < distance(closest, ant) ? current : closest
        );
        
        // Move toward food
        const angleToFood = Math.atan2(closestFood.y - ant.y, closestFood.x - ant.x);
        ant.direction = lerp(ant.direction, angleToFood, 0.3);
        
        // If very close, pick up food
        if (distance(closestFood, ant) < 5) {
            const amountToTake = Math.min(5, closestFood.amount);
            closestFood.amount -= amountToTake;
            closestFood.size = Math.sqrt(closestFood.amount) * 0.5;
            
            // Ant carries food back
            ant.carryingFood = amountToTake;
            ant.task = 'return_to_queen';
            
            // Update food count
            updateFoodCount();
            
            // Drop food pheromone
            pheromones.push(createPheromone(ant.x, ant.y, 'FOOD', 1.0));
            return;
        }
    } else {
        // No food nearby, follow food pheromones or explore
        const foodPheromones = pheromones.filter(p => 
            p.type === 'FOOD' && distance(p, ant) < 40
        );
        
        if (foodPheromones.length > 0 && Math.random() < 0.6) {
            // Follow the strongest food pheromone
            const strongestPheromone = foodPheromones.reduce((strongest, current) => 
                current.strength > strongest.strength ? current : strongest
            );
            
            const angleToTarget = Math.atan2(strongestPheromone.y - ant.y, strongestPheromone.x - ant.x);
            ant.direction = lerp(ant.direction, angleToTarget, 0.2);
        } else {
            // Random movement with occasional direction change
            if (Math.random() < 0.05 * deltaTime) {
                ant.direction += (Math.random() - 0.5) * Math.PI / 2;
            }
            
            // Switch back to exploration if no food found for a while
            if (Math.random() < 0.01 * deltaTime) {
                ant.task = 'explore';
            }
        }
    }
    
    // Move in current direction
    ant.x += Math.cos(ant.direction) * ant.speed * deltaTime;
    ant.y += Math.sin(ant.direction) * ant.speed * deltaTime;
}

function handleReturnToQueen(ant, deltaTime) {
    // Follow home pheromones or head toward the queen
    if (queen) {
        // If near the queen, deliver food or deposit dirt
        if (distance(ant, queen) < 30) {
            if (ant.carryingFood) {
                // Deliver food to queen
                queen.energy += ant.carryingFood * 2;
                ant.carryingFood = null;
                ant.energy += 10; // Ant gets energy for delivering food
                ant.task = 'explore';
            } else if (ant.carryingDirt) {
                // Find suitable spot to deposit dirt near surface
                const depositX = ant.x + (Math.random() - 0.5) * 40;
                const depositY = Math.min(50 + Math.random() * 30, antCanvas.height - GRID_SIZE);
                
                // Snap to grid
                const depositCol = Math.floor(depositX / GRID_SIZE);
                const depositRow = Math.floor(depositY / GRID_SIZE);
                
                // Check if the spot is free
                const existingDirt = dirt.find(d => 
                    (d.state === 'placed' || d.state === 'deposited') && 
                    d.col === depositCol && 
                    d.row === depositRow
                );
                
                if (!existingDirt) {
                    // Deposit the dirt
                    ant.carryingDirt.state = 'deposited';
                    ant.carryingDirt.col = depositCol;
                    ant.carryingDirt.row = depositRow;
                    ant.carryingDirt.x = depositCol * GRID_SIZE;
                    ant.carryingDirt.y = depositRow * GRID_SIZE;
                    ant.carryingDirt = null;
                    
                    // Return to previous task or start exploring
                    ant.task = Math.random() < 0.6 ? 'excavate' : 'explore';
                    renderDirt();
                } else {
                    // Try to find another spot next frame
                    const angleAwayFromQueen = Math.atan2(ant.y - queen.y, ant.x - queen.x);
                    ant.direction = lerp(ant.direction, angleAwayFromQueen, 0.3);
                    ant.x += Math.cos(ant.direction) * ant.speed * deltaTime;
                    ant.y += Math.sin(ant.direction) * ant.speed * deltaTime;
                }
            } else {
                // Nothing to deliver, return to exploration
                ant.task = 'explore';
            }
        } else {
            // Move toward queen
            // Remember the path we've taken
            if (ant.memoryPath.length < 10 && Math.random() < 0.1) {
                ant.memoryPath.push({x: ant.x, y: ant.y});
            }
            
            // First try to follow home pheromones
            const homePheromones = pheromones.filter(p => 
                p.type === 'HOME' && distance(p, ant) < 30
            );
            
            if (homePheromones.length > 0 && Math.random() < 0.7) {
                const strongestPheromone = homePheromones.reduce((strongest, current) => 
                    current.strength > strongest.strength ? current : strongest
                );
                
                const angleToTarget = Math.atan2(strongestPheromone.y - ant.y, strongestPheromone.x - ant.x);
                ant.direction = lerp(ant.direction, angleToTarget, 0.2);
            } else {
                // Direct path to queen
                const angleToQueen = Math.atan2(queen.y - ant.y, queen.x - ant.x);
                ant.direction = lerp(ant.direction, angleToQueen, 0.1);
                
                // Drop pheromone to mark path back
                if (ant.carryingFood && Math.random() < 0.15) {
                    pheromones.push(createPheromone(ant.x, ant.y, 'FOOD', 0.8));
                }
            }
            
            // Avoid obstacles
            handleCollisions(ant);
            
            // Move toward target
            ant.x += Math.cos(ant.direction) * ant.speed * deltaTime;
            ant.y += Math.sin(ant.direction) * ant.speed * deltaTime;
        }
    } else {
        // No queen (shouldn't happen), return to exploration
        ant.task = 'explore';
    }
}

function handleCollisions(ant) {
    // Check for collision with dirt
    const gridX = Math.floor(ant.x / GRID_SIZE);
    const gridY = Math.floor(ant.y / GRID_SIZE);
    
    const collidingDirt = dirt.find(d => 
        (d.state === 'placed' || d.state === 'deposited') && 
        d.col === gridX && 
        d.row === gridY
    );
    
    if (collidingDirt) {
        // Push ant out of dirt
        const centerX = collidingDirt.x + GRID_SIZE / 2;
        const centerY = collidingDirt.y + GRID_SIZE / 2;
        const angleFromCenter = Math.atan2(ant.y - centerY, ant.x - centerX);
        
        ant.x = centerX + Math.cos(angleFromCenter) * (GRID_SIZE / 2 + ant.size);
        ant.y = centerY + Math.sin(angleFromCenter) * (GRID_SIZE / 2 + ant.size);
        
        // Adjust direction to avoid dirt
        ant.direction = angleFromCenter;
    }
    
    // Keep ants within canvas bounds
    if (ant.x < ant.size) {
        ant.x = ant.size;
        ant.direction = Math.PI - ant.direction;
    } else if (ant.x > antCanvas.width - ant.size) {
        ant.x = antCanvas.width - ant.size;
        ant.direction = Math.PI - ant.direction;
    }
    
    if (ant.y < ant.size) {
        ant.y = ant.size;
        ant.direction = -ant.direction;
    } else if (ant.y > antCanvas.height - ant.size) {
        ant.y = antCanvas.height - ant.size;
        ant.direction = -ant.direction;
    }
}

// Main update function for the entire simulation
function update(timestamp) {
    if (!lastFrameTime) lastFrameTime = timestamp;
    const deltaTime = (timestamp - lastFrameTime) / 1000 * simulationSpeed;
    lastFrameTime = timestamp;
    
    if (simulationRunning) {
        updateDirt(deltaTime);
        updateAnts(deltaTime);
        updateFood(deltaTime);
        updateStats();
    }
    
    requestAnimationFrame(update);
}

// Event handlers
playPauseBtn.addEventListener('click', () => {
    simulationRunning = !simulationRunning;
    playPauseBtn.textContent = simulationRunning ? 'Pause' : 'Play';
});

speedSlider.addEventListener('input', () => {
    simulationSpeed = parseInt(speedSlider.value);
});

addFoodBtn.addEventListener('click', () => {
    foodPlacementMode = !foodPlacementMode;
    addFoodBtn.textContent = foodPlacementMode ? 'Cancel Food' : 'Add Food';
});

togglePheromonesBtn.addEventListener('click', () => {
    showPheromones = !showPheromones;
    togglePheromonesBtn.textContent = showPheromones ? 'Hide Pheromones' : 'Show Pheromones';
    renderPheromones();
});

resetBtn.addEventListener('click', () => {
    initializeSimulation();
});

// Mouse position tracking
antCanvas.addEventListener('mousemove', (e) => {
    const rect = antCanvas.getBoundingClientRect();
    mousePos.x = e.clientX - rect.left;
    mousePos.y = e.clientY - rect.top;
});

// Food placement
antCanvas.addEventListener('click', () => {
    if (foodPlacementMode) {
        food.push(createFood(mousePos.x, mousePos.y, 50));
        updateFoodCount();
        renderAnts();
    }
});

// Initialize and start the simulation
initializeSimulation();
requestAnimationFrame(update);