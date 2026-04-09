/**
 * Local food nutrition database
 * Ported from calorie-detective v1.0.2
 * Used as fallback when AI food recognition fails
 */

// Nutrition data per 100g
const COMMON_FOODS = {
  '米饭': { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 },
  '面条': { calories: 110, protein: 2.5, carbs: 25, fat: 0.5 },
  '馒头': { calories: 220, protein: 7, carbs: 47, fat: 1 },
  '面包': { calories: 265, protein: 9, carbs: 49, fat: 3 },
  '鸡蛋': { calories: 155, protein: 13, carbs: 1.1, fat: 11 },
  '牛奶': { calories: 42, protein: 3.4, carbs: 5, fat: 1 },
  '苹果': { calories: 52, protein: 0.3, carbs: 14, fat: 0.2 },
  '香蕉': { calories: 89, protein: 1.1, carbs: 23, fat: 0.3 },
  '鸡肉': { calories: 165, protein: 31, carbs: 0, fat: 3.6 },
  '猪肉': { calories: 242, protein: 27, carbs: 0, fat: 14 },
  '牛肉': { calories: 250, protein: 26, carbs: 0, fat: 15 },
  '鱼': { calories: 206, protein: 22, carbs: 0, fat: 12 },
  '青菜': { calories: 20, protein: 2, carbs: 3, fat: 0.3 },
  '土豆': { calories: 77, protein: 2, carbs: 17, fat: 0.1 },
  '番茄': { calories: 18, protein: 0.9, carbs: 3.9, fat: 0.2 },
};

// Serving unit multipliers (relative to 100g)
const SERVING_UNITS = {
  '碗': 1.5,
  '盘': 2.0,
  '个': 1.0,
  '杯': 2.4,
  '片': 0.3,
};

/**
 * Fuzzy match a food name against COMMON_FOODS.
 * Tries exact match first, then substring match, then returns null.
 * @param {string} name - food name to search
 * @returns {object|null} - { name, ...nutritionData } or null
 */
function findFood(name) {
  if (!name) return null;

  // Exact match
  if (COMMON_FOODS[name]) {
    return { name, ...COMMON_FOODS[name] };
  }

  // Substring match: check if input contains a known food name,
  // or if a known food name contains the input
  const keys = Object.keys(COMMON_FOODS);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (name.includes(key) || key.includes(name)) {
      return { name: key, ...COMMON_FOODS[key] };
    }
  }

  return null;
}

/**
 * Parse a Chinese serving description into a multiplier (relative to 100g).
 * Examples: "1碗" -> 1.5, "2个" -> 2.0, "半碗" -> 0.75
 * @param {string} serving - serving description
 * @returns {number} - multiplier
 */
function parseServing(serving) {
  if (!serving) return 1.0;

  // Find the unit
  let unitMultiplier = 1.0;
  const unitKeys = Object.keys(SERVING_UNITS);
  for (let i = 0; i < unitKeys.length; i++) {
    if (serving.includes(unitKeys[i])) {
      unitMultiplier = SERVING_UNITS[unitKeys[i]];
      break;
    }
  }

  // Extract the quantity number
  let quantity = 1.0;
  if (serving.includes('半')) {
    quantity = 0.5;
  }
  const match = serving.match(/(\d+(\.\d+)?)/);
  if (match) {
    quantity = parseFloat(match[1]);
  }

  return quantity * unitMultiplier;
}

/**
 * Calculate nutrition for a single food item with a serving description.
 * @param {string} foodName - food name
 * @param {string} [serving] - serving description (e.g. "1碗")
 * @returns {object|null} - nutrition data or null if food not found
 */
function calculateNutrition(foodName, serving) {
  const food = findFood(foodName);
  if (!food) return null;

  const multiplier = parseServing(serving);
  return {
    name: food.name,
    serving: serving || '1份',
    calories: Math.round(food.calories * multiplier),
    protein: Math.round(food.protein * multiplier * 10) / 10,
    carbs: Math.round(food.carbs * multiplier * 10) / 10,
    fat: Math.round(food.fat * multiplier * 10) / 10,
  };
}

/**
 * Calculate total nutrition for a meal (array of food names).
 * @param {string[]} foodNames - array of food name strings
 * @returns {object} - { items, totalCalories, totalProtein, totalCarbs, totalFat }
 */
function calculateMeal(foodNames) {
  const items = [];
  let totalCalories = 0;
  let totalProtein = 0;
  let totalCarbs = 0;
  let totalFat = 0;

  for (let i = 0; i < foodNames.length; i++) {
    const result = calculateNutrition(foodNames[i]);
    if (result) {
      items.push(result);
      totalCalories += result.calories;
      totalProtein += result.protein;
      totalCarbs += result.carbs;
      totalFat += result.fat;
    }
  }

  return {
    items,
    totalCalories,
    totalProtein: Math.round(totalProtein * 10) / 10,
    totalCarbs: Math.round(totalCarbs * 10) / 10,
    totalFat: Math.round(totalFat * 10) / 10,
  };
}

module.exports = {
  COMMON_FOODS,
  findFood,
  parseServing,
  calculateNutrition,
  calculateMeal,
};
