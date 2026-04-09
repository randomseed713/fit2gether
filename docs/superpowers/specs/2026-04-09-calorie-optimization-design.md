# Calorie Calculation Optimization Design

Reference: [calorie-detective v1.0.2](https://github.com/openclaw/skills/blob/main/skills/aaa2531349/calorie/)

## Overview

Enhance the calorie calculation system with detailed per-food nutrition breakdown, macronutrient tracking (protein/carbs/fat), a local food nutrition database for fallback/validation, and improved AI scoring with nutrition-aware suggestions.

## 1. Data Model Changes

### Meal structure (per meal: breakfast/lunch/dinner)

Current:
```js
{ completed: boolean, food: string, calories: number, imageFileId: string }
```

New (backward-compatible, new fields are additive):
```js
{
  completed: boolean,
  food: string,               // "米饭、红烧肉、青菜" (unchanged)
  calories: number,           // total calories (unchanged)
  imageFileId: string,        // (unchanged)
  items: [                    // NEW: per-food breakdown
    {
      name: string,           // "米饭"
      calories: number,       // 195
      protein: number,        // 4.1 (g)
      carbs: number,          // 42 (g)
      fat: number,            // 0.5 (g)
      serving: string         // "1碗(150g)"
    }
  ],
  totalProtein: number,       // NEW: meal total protein (g)
  totalCarbs: number,         // NEW: meal total carbs (g)
  totalFat: number            // NEW: meal total fat (g)
}
```

Legacy records without `items` field continue to work - UI falls back to showing only total calories.

## 2. Cloud Function: aiMealRecognize

### Prompt change

Replace current prompt (returns `{food, calories}`) with a detailed prompt requesting per-food nutrition breakdown:

```
你是一位专业营养师。请识别图片中的食物，估算每种食物的营养数据。
返回 JSON 格式：
{
  "description": "简短描述这顿饭",
  "items": [
    {"name": "食物名", "calories": 热量(整数,大卡), "protein": 蛋白质(g), "carbs": 碳水(g), "fat": 脂肪(g), "serving": "份量描述"}
  ],
  "totalCalories": 总热量(整数),
  "totalProtein": 总蛋白质(g),
  "totalCarbs": 总碳水(g),
  "totalFat": 总脂肪(g)
}
只返回 JSON，不要返回其他内容。
```

### Return structure change

```js
{
  success: true,
   {
    food: "米饭、红烧肉、青菜",     // backward-compatible
    calories: 445,                   // backward-compatible
    items: [                         // NEW
      { name: "米饭", calories: 195, protein: 4.1, carbs: 42, fat: 0.5, serving: "1碗(150g)" },
      ...
    ],
    totalProtein: 30.1,              // NEW
    totalCarbs: 47,                  // NEW
    totalFat: 15.5                   // NEW
  }
}
```

The `food` field is derived by joining all item names with Chinese comma. The `calories` field equals `totalCalories`. This ensures backward compatibility with existing consumers.

## 3. Local Food Nutrition Database

### New file: `miniprogram/utils/nutrition-db.js`

Port data and logic from calorie-detective's `calorie_calculator.py`:

**Data** - `COMMON_FOODS` dictionary (per 100g), directly from the Python source:
```js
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
```

**Functions** - ported from `NutritionCalculator` class:

```js
// Fuzzy match food name against database
// Exact match first, then substring match, then default estimate
findFood(name) → { calories, protein, carbs, fat } | null

// Parse Chinese serving descriptions to multiplier (vs 100g base)
// "1碗" → 1.5, "1盘" → 2.0, "1个" → 1.0, "100克" → 1.0
parseServing(serving) → number

// Calculate nutrition for a single food with serving
calculateNutrition(foodName, serving) → { calories, protein, carbs, fat }

// Calculate nutrition for a full meal (multiple foods)
calculateMeal(foods: [{name, serving}]) → { items: [...], totalCalories, totalProtein, totalCarbs, totalFat }
```

**Usage scenarios:**
1. AI recognition fails → user manually inputs food name → local DB estimates nutrition
2. AI returns data but no items breakdown → local DB provides fallback breakdown

## 4. Frontend: Checkin Page UI

### Per-meal card enhancement

Below the existing food name and calorie inputs, add a collapsible nutrition breakdown section.

**Collapsed state (default):**
- One-line macros summary: `蛋白质 30.1g | 碳水 47g | 脂肪 15.5g`
- Expand toggle: `[展开详情]`
- Only visible when `items` array exists and is non-empty

**Expanded state:**
- Each food item as a row: name, serving, calories
- Below each: protein/carbs/fat in smaller text
- Collapse toggle: `[收起]`

**Fallback behavior:**
- No `items` data (legacy records, manual input without DB match): only show total calories, no expand button
- Manual food input with local DB match: show estimated breakdown, label as "估算值"

### Data flow change in `uploadAndRecognize()`

Currently sets `food` and `calories` from AI response. Updated to also set `items`, `totalProtein`, `totalCarbs`, `totalFat`.

### New handler for manual food input fallback

When user types food name manually and no AI recognition was done, on blur/submit attempt local DB lookup via `nutrition-db.js` to populate estimated nutrition data.

## 5. Cloud Function: aiScore Enhancement

### Input data change

Pass per-meal `items` and macros to the scoring prompt. The prompt section for each meal changes from:

```
- 早餐：已完成，米饭、鸡蛋，约300大卡
```

to:

```
- 早餐：已完成，米饭(1碗150g, 195大卡)、鸡蛋(1个, 155大卡)，共350大卡
  蛋白质 15.7g | 碳水 29.1g | 脂肪 11.3g
```

### Prompt addition

Add a section to the scoring prompt instructing AI to analyze macronutrient balance and provide targeted suggestions (e.g., "protein too low, add eggs/chicken breast").

### Return structure change

Add macros totals to the score object:

```js
{
  total: 85,
  estimatedIntake: 1200,
  estimatedBurn: 250,
  totalProtein: 65.2,       // NEW
  totalCarbs: 120,           // NEW
  totalFat: 35.5,            // NEW
  comment: "...",
  suggestions: "..."
}
```

The scoring rubric (60+20+20 point structure) remains unchanged. The enhancement is in the quality and specificity of AI comments and suggestions.

## 6. Score Modal & Home Page

### score-modal component

Add a macros summary row below the existing intake/burn display:

```
预估摄入: 1200 大卡  |  预估消耗: 250 大卡
蛋白质 65.2g  |  碳水 120g  |  脂肪 35.5g     ← NEW
```

Component properties update: add `totalProtein`, `totalCarbs`, `totalFat` to the `score` object schema.

### home page

In the AI score section's data overview, add the same macros summary row, consistent with the score-modal display.

## 7. Files to Change

| File | Change |
|------|--------|
| `cloudfunctions/aiMealRecognize/index.js` | Enhanced prompt, richer return structure |
| `cloudfunctions/aiScore/index.js` | Enhanced prompt with macros, return macros in score |
| `miniprogram/utils/nutrition-db.js` | **NEW** - local food database + calculation functions |
| `miniprogram/pages/checkin/index.js` | Handle new data fields, manual input fallback, expand/collapse state |
| `miniprogram/pages/checkin/index.wxml` | Nutrition breakdown UI, expand/collapse toggle |
| `miniprogram/pages/checkin/index.wxss` | Styles for nutrition breakdown section |
| `miniprogram/components/score-modal/index.js` | Accept macros in score property |
| `miniprogram/components/score-modal/index.wxml` | Display macros summary row |
| `miniprogram/pages/home/index.wxml` | Display macros summary in score section |
| `miniprogram/pages/checkin/index.js` (normalizeMeal) | Handle `items`, `totalProtein`, `totalCarbs`, `totalFat` in legacy normalization |

## 8. Backward Compatibility

- All new fields are additive; existing data continues to work
- `food` and `calories` fields preserved in their original form
- `normalizeMeal()` in checkin page defaults new fields to empty/zero
- UI conditionally renders nutrition breakdown only when `items` exists
- aiScore prompt gracefully handles missing macros data (falls back to current behavior)
