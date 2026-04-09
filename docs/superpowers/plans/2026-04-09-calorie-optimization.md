# 卡路里计算功能优化 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 增强卡路里计算系统，支持每种食物的详细营养分解、宏量营养素追踪、本地食物数据库兜底，以及营养数据驱动的 AI 评分优化。

**Architecture:** 云函数 `aiMealRecognize` 返回每种食物的独立营养数据（热量+蛋白质/碳水/脂肪+份量）。新增本地食物数据库 `nutrition-db.js` 作为 AI 识别失败时的兜底。前端打卡页展示可折叠的营养分解详情。AI 评分云函数利用宏量营养素数据给出更精准的建议。

**Tech Stack:** 微信小程序、微信云函数、DashScope kimi-k2.5 API

---

## 文件结构

| 文件 | 职责 |
|------|------|
| `miniprogram/utils/nutrition-db.js` | **新建** - 本地食物营养数据库，模糊匹配、份量解析、营养计算 |
| `cloudfunctions/aiMealRecognize/index.js` | 增强 prompt 返回详细营养分解，保持向后兼容 |
| `cloudfunctions/aiScore/index.js` | 增强 prompt 传入宏量营养素，返回值新增宏量数据 |
| `miniprogram/pages/checkin/index.js` | 处理新数据字段、手动输入兜底、展开/收起状态 |
| `miniprogram/pages/checkin/index.wxml` | 营养分解 UI、展开/收起切换 |
| `miniprogram/pages/checkin/index.wxss` | 营养分解区域样式 |
| `miniprogram/components/score-modal/index.js` | 接受 score 中的宏量数据 |
| `miniprogram/components/score-modal/index.wxml` | 显示宏量营养素摘要行 |
| `miniprogram/pages/home/index.wxml` | 评分区域显示宏量营养素摘要 |

---

### Task 1: 新建本地食物营养数据库

**Files:**
- Create: `miniprogram/utils/nutrition-db.js`

- [ ] **Step 1: 创建 nutrition-db.js**

从 calorie-detective 的 `calorie_calculator.py` 移植数据和逻辑，创建 `miniprogram/utils/nutrition-db.js`：

```js
/**
 * Local food nutrition database
 * Ported from calorie-detective v1.0.2 calorie_calculator.py
 * Data is per 100g
 */

// Common foods nutrition data (per 100g)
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

/**
 * Fuzzy match food name against database
 * Exact match first, then substring match, then null
 */
function findFood(name) {
  if (!name) return null;
  const normalized = name.toLowerCase().trim();

  // Exact match
  if (COMMON_FOODS[normalized]) {
    return { ...COMMON_FOODS[normalized] };
  }

  // Substring match
  for (const [key, nutrition] of Object.entries(COMMON_FOODS)) {
    if (key.includes(normalized) || normalized.includes(key)) {
      return { ...nutrition };
    }
  }

  return null;
}

/**
 * Parse Chinese serving description to multiplier (vs 100g base)
 * "1碗" -> 1.5, "1盘" -> 2.0, "1个" -> 1.0, "100克" -> 1.0
 */
function parseServing(serving) {
  if (!serving) return 1.0;
  const s = serving.toLowerCase();

  // Extract number
  const numbers = s.match(/\d+\.?\d*/);
  if (numbers) {
    return parseFloat(numbers[0]);
  }

  // Common serving estimates
  if (s.includes('碗')) return 1.5;
  if (s.includes('盘')) return 2.0;
  if (s.includes('个')) return 1.0;
  if (s.includes('杯')) return 2.4;
  if (s.includes('片')) return 0.3;

  return 1.0;
}

/**
 * Calculate nutrition for a single food with serving
 */
function calculateNutrition(foodName, serving) {
  const base = findFood(foodName);
  if (!base) return null;

  const multiplier = parseServing(serving);
  return {
    name: foodName,
    calories: Math.round(base.calories * multiplier),
    protein: Math.round(base.protein * multiplier * 10) / 10,
    carbs: Math.round(base.carbs * multiplier * 10) / 10,
    fat: Math.round(base.fat * multiplier * 10) / 10,
    serving: serving || '100g'
  };
}

/**
 * Calculate nutrition for a full meal (multiple foods)
 * Input: array of food name strings (e.g. from user typing "米饭、鸡蛋")
 */
function calculateMeal(foodNames) {
  const items = [];
  let totalCalories = 0;
  let totalProtein = 0;
  let totalCarbs = 0;
  let totalFat = 0;

  for (const name of foodNames) {
    const trimmed = name.trim();
    if (!trimmed) continue;

    const result = calculateNutrition(trimmed, '1份');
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
    totalFat: Math.round(totalFat * 10) / 10
  };
}

module.exports = {
  COMMON_FOODS,
  findFood,
  parseServing,
  calculateNutrition,
  calculateMeal
};
```

- [ ] **Step 2: 验证模块可加载**

在微信开发者工具中确认编译无报错，`nutrition-db.js` 可被 require。

- [ ] **Step 3: 提交**

```bash
git add miniprogram/utils/nutrition-db.js
git commit -m "feat: add local food nutrition database

Port COMMON_FOODS data and calculation logic from
calorie-detective v1.0.2 calorie_calculator.py"
```

---

### Task 2: 增强 aiMealRecognize 云函数

**Files:**
- Modify: `cloudfunctions/aiMealRecognize/index.js`

- [ ] **Step 1: 更新 prompt 和返回结构**

修改 `cloudfunctions/aiMealRecognize/index.js`，将 prompt 从返回 `{food, calories}` 改为返回每种食物的详细营养分解。

将第 61-63 行的 prompt 替换为：

```js
    const prompt = `你是一位专业营养师。请识别图片中的食物，估算每种食物的营养数据。
返回 JSON 格式：
{
  "items": [
    {"name": "食物名", "calories": 热量(整数,大卡), "protein": 蛋白质(浮点数,g), "carbs": 碳水(浮点数,g), "fat": 脂肪(浮点数,g), "serving": "份量描述如1碗(150g)"}
  ],
  "totalCalories": 总热量(整数,大卡),
  "totalProtein": 总蛋白质(浮点数,g),
  "totalCarbs": 总碳水(浮点数,g),
  "totalFat": 总脂肪(浮点数,g)
}
只返回 JSON，不要返回其他内容。`;
```

将第 106-112 行的返回结构替换为：

```js
    const items = parsed.items || [];
    const foodNames = items.map(item => item.name).join('、');

    return {
      success: true,
       {
        food: foodNames || parsed.food || '',
        calories: parseInt(parsed.totalCalories) || parseInt(parsed.calories) || 0,
        items: items.map(item => ({
          name: item.name || '',
          calories: parseInt(item.calories) || 0,
          protein: parseFloat(item.protein) || 0,
          carbs: parseFloat(item.carbs) || 0,
          fat: parseFloat(item.fat) || 0,
          serving: item.serving || ''
        })),
        totalProtein: parseFloat(parsed.totalProtein) || 0,
        totalCarbs: parseFloat(parsed.totalCarbs) || 0,
        totalFat: parseFloat(parsed.totalFat) || 0
      }
    };
```

- [ ] **Step 2: 验证**

在微信开发者工具中上传并部署云函数，用测试图片调用验证返回格式正确。

- [ ] **Step 3: 提交**

```bash
git add cloudfunctions/aiMealRecognize/index.js
git commit -m "feat: enhance aiMealRecognize with per-food nutrition breakdown

Return items array with calories/protein/carbs/fat per food.
Maintain backward-compatible food and calories fields."
```

---

### Task 3: 更新打卡页数据处理

**Files:**
- Modify: `miniprogram/pages/checkin/index.js`

- [ ] **Step 1: 更新 data 中的 form 初始结构和 normalizeMeal**

在 `index.js` 第 10-12 行，每餐初始数据新增字段：

```js
      breakfast: { completed: false, food: '', calories: 0, imageFileId: '', items: [], totalProtein: 0, totalCarbs: 0, totalFat: 0 },
      lunch: { completed: false, food: '', calories: 0, imageFileId: '', items: [], totalProtein: 0, totalCarbs: 0, totalFat: 0 },
      dinner: { completed: false, food: '', calories: 0, imageFileId: '', items: [], totalProtein: 0, totalCarbs: 0, totalFat: 0 },
```

在第 34 行 data 中新增展开状态：

```js
    expanded: { breakfast: false, lunch: false, dinner: false }
```

更新第 59-68 行的 `normalizeMeal` 函数：

```js
        const normalizeMeal = (meal) => {
          if (!meal || typeof meal !== 'object') {
            return { completed: !!meal, food: '', calories: 0, imageFileId: '', items: [], totalProtein: 0, totalCarbs: 0, totalFat: 0 };
          }
          return {
            completed: meal.completed || false,
            food: meal.food || '',
            calories: meal.calories || 0,
            imageFileId: meal.imageFileId || '',
            items: meal.items || [],
            totalProtein: meal.totalProtein || 0,
            totalCarbs: meal.totalCarbs || 0,
            totalFat: meal.totalFat || 0
          };
        };
```

- [ ] **Step 2: 更新 uploadAndRecognize 处理新字段**

在第 169-174 行，AI 识别成功后的 setData 从：

```js
        const { food, calories } = recognizeRes.result.data;
        this.setData({
          [`form.${key}.food`]: food,
          [`form.${key}.calories`]: calories
        });
```

替换为：

```js
        const { food, calories, items, totalProtein, totalCarbs, totalFat } = recognizeRes.result.data;
        this.setData({
          [`form.${key}.food`]: food,
          [`form.${key}.calories`]: calories,
          [`form.${key}.items`]: items || [],
          [`form.${key}.totalProtein`]: totalProtein || 0,
          [`form.${key}.totalCarbs`]: totalCarbs || 0,
          [`form.${key}.totalFat`]: totalFat || 0
        });
```

- [ ] **Step 3: 添加展开/收起和手动输入兜底处理方法**

在文件顶部（第 2 行之后）添加 require：

```js
const { calculateMeal } = require('../../utils/nutrition-db');
```

在 `onMealCaloriesInput` 方法之后（约第 193 行后），添加新方法：

```js
  toggleNutritionDetail(e) {
    const key = e.currentTarget.dataset.key;
    this.setData({
      [`expanded.${key}`]: !this.data.expanded[key]
    });
  },

  onMealFoodBlur(e) {
    const key = e.currentTarget.dataset.key;
    const meal = this.data.form[key];
    // Only fallback when no AI items exist and user typed food manually
    if (meal.food && (!meal.items || meal.items.length === 0)) {
      const foodNames = meal.food.split(/[、,，\s]+/);
      const result = calculateMeal(foodNames);
      if (result.items.length > 0) {
        this.setData({
          [`form.${key}.items`]: result.items,
          [`form.${key}.totalProtein`]: result.totalProtein,
          [`form.${key}.totalCarbs`]: result.totalCarbs,
          [`form.${key}.totalFat`]: result.totalFat
        });
        // Also set calories if not already set
        if (!meal.calories) {
          this.setData({
            [`form.${key}.calories`]: result.totalCalories
          });
        }
      }
    }
  },
```

- [ ] **Step 4: 提交**

```bash
git add miniprogram/pages/checkin/index.js
git commit -m "feat: handle nutrition breakdown data in checkin page

Add items/macros to meal data model, update uploadAndRecognize
to store detailed nutrition, add local DB fallback on manual input."
```

---

### Task 4: 更新打卡页 UI 模板

**Files:**
- Modify: `miniprogram/pages/checkin/index.wxml`

- [ ] **Step 1: 在每餐卡片中添加营养分解 UI**

在 `index.wxml` 的第 113 行（`</view>` 关闭 `meal-calories-row` 之后，`</view>` 关闭 `meal-detail` 之前），插入营养分解区域：

```xml
            <!-- Nutrition breakdown -->
            <view wx:if="{{form[item.key].items && form[item.key].items.length > 0}}" class="nutrition-section">
              <view class="nutrition-summary">
                <text class="nutrition-macro">蛋白质 {{form[item.key].totalProtein}}g</text>
                <text class="nutrition-sep">|</text>
                <text class="nutrition-macro">碳水 {{form[item.key].totalCarbs}}g</text>
                <text class="nutrition-sep">|</text>
                <text class="nutrition-macro">脂肪 {{form[item.key].totalFat}}g</text>
              </view>
              <view class="nutrition-toggle" bindtap="toggleNutritionDetail" data-key="{{item.key}}">
                <text>{{expanded[item.key] ? '收起' : '展开详情'}}</text>
              </view>
              <view wx:if="{{expanded[item.key]}}" class="nutrition-detail">
                <view class="nutrition-item" wx:for="{{form[item.key].items}}" wx:for-item="food" wx:key="name">
                  <view class="nutrition-item-header">
                    <text class="nutrition-item-name">{{food.name}}</text>
                    <text class="nutrition-item-serving" wx:if="{{food.serving}}">({{food.serving}})</text>
                    <text class="nutrition-item-cal">{{food.calories}} 大卡</text>
                  </view>
                  <view class="nutrition-item-macros">
                    <text>蛋白质 {{food.protein}}g</text>
                    <text class="nutrition-sep">|</text>
                    <text>碳水 {{food.carbs}}g</text>
                    <text class="nutrition-sep">|</text>
                    <text>脂肪 {{food.fat}}g</text>
                  </view>
                </view>
              </view>
            </view>
```

同时在第 100 行 food input 上添加 `bindblur` 事件：

将：
```xml
            <input
              class="meal-food-input"
              value="{{form[item.key].food}}"
              bindinput="onMealFoodInput"
              data-key="{{item.key}}"
              placeholder="吃了什么？"
            />
```

替换为：
```xml
            <input
              class="meal-food-input"
              value="{{form[item.key].food}}"
              bindinput="onMealFoodInput"
              bindblur="onMealFoodBlur"
              data-key="{{item.key}}"
              placeholder="吃了什么？"
            />
```

- [ ] **Step 2: 验证**

在微信开发者工具中查看编译无报错，UI 正常渲染。

- [ ] **Step 3: 提交**

```bash
git add miniprogram/pages/checkin/index.wxml
git commit -m "feat: add nutrition breakdown UI to checkin meal cards

Show macros summary, expandable per-food detail, and
bindblur for local DB fallback on manual food input."
```

---

### Task 5: 添加营养分解样式

**Files:**
- Modify: `miniprogram/pages/checkin/index.wxss`

- [ ] **Step 1: 在文件末尾添加营养分解样式**

在 `index.wxss` 文件末尾追加：

```css
/* Nutrition breakdown */
.nutrition-section {
  margin-top: 16rpx;
  padding: 16rpx;
  background: #fefce8;
  border-radius: 12rpx;
}

.nutrition-summary {
  display: flex;
  align-items: center;
  gap: 8rpx;
  flex-wrap: wrap;
}

.nutrition-macro {
  font-size: 22rpx;
  font-weight: 500;
  color: #92400e;
}

.nutrition-sep {
  font-size: 20rpx;
  color: #d1d5db;
}

.nutrition-toggle {
  margin-top: 12rpx;
  text-align: center;
  font-size: 22rpx;
  color: #6b7280;
  text-decoration: underline;
  padding: 8rpx 0;
}

.nutrition-detail {
  margin-top: 12rpx;
  display: flex;
  flex-direction: column;
  gap: 12rpx;
}

.nutrition-item {
  padding: 12rpx;
  background: #fff;
  border-radius: 8rpx;
}

.nutrition-item-header {
  display: flex;
  align-items: center;
  gap: 8rpx;
}

.nutrition-item-name {
  font-size: 24rpx;
  font-weight: 600;
  color: #374151;
}

.nutrition-item-serving {
  font-size: 20rpx;
  color: #9ca3af;
}

.nutrition-item-cal {
  margin-left: auto;
  font-size: 24rpx;
  font-weight: 600;
  color: #f43f5e;
}

.nutrition-item-macros {
  display: flex;
  align-items: center;
  gap: 8rpx;
  margin-top: 6rpx;
  font-size: 20rpx;
  color: #6b7280;
}
```

- [ ] **Step 2: 验证**

在微信开发者工具中确认营养分解区域样式正确，展开/收起交互正常。

- [ ] **Step 3: 提交**

```bash
git add miniprogram/pages/checkin/index.wxss
git commit -m "feat: add nutrition breakdown styles for checkin page"
```

---

### Task 6: 增强 aiScore 云函数

**Files:**
- Modify: `cloudfunctions/aiScore/index.js`

- [ ] **Step 1: 更新 prompt 中的每餐数据描述**

修改 `cloudfunctions/aiScore/index.js`。

将第 56-64 行的每餐状态构建代码替换为：

```js
    const formatMealInfo = (meal, label) => {
      const status = meal?.completed ? '已完成' : '未完成';
      if (!meal?.completed) return `- ${label}：${status}`;

      const food = meal?.food || '未记录';
      const cal = meal?.calories ? `，共${meal.calories}大卡` : '';

      // Build per-item detail if available
      const items = meal?.items || [];
      let itemsDetail = '';
      if (items.length > 0) {
        const itemStrs = items.map(i => `${i.name}(${i.serving || '1份'}, ${i.calories}大卡)`).join('、');
        itemsDetail = itemStrs;
      } else {
        itemsDetail = food;
      }

      // Macros line
      const protein = meal?.totalProtein || 0;
      const carbs = meal?.totalCarbs || 0;
      const fat = meal?.totalFat || 0;
      const macrosLine = (protein || carbs || fat)
        ? `\n  蛋白质 ${protein}g | 碳水 ${carbs}g | 脂肪 ${fat}g`
        : '';

      return `- ${label}：${status}，${itemsDetail}${cal}${macrosLine}`;
    };

    const breakfastLine = formatMealInfo(checkinData.breakfast, '早餐');
    const lunchLine = formatMealInfo(checkinData.lunch, '午餐');
    const dinnerLine = formatMealInfo(checkinData.dinner, '晚餐');
```

将 prompt 中第 86-88 行的三餐行从：

```
- 早餐：${breakfastStatus}，${breakfastFood}${breakfastCal}
- 午餐：${lunchStatus}，${lunchFood}${lunchCal}
- 晚餐：${dinnerStatus}，${dinnerFood}${dinnerCal}
```

替换为：

```
${breakfastLine}
${lunchLine}
${dinnerLine}
```

- [ ] **Step 2: 在 prompt 中添加宏量营养素分析指导**

在 prompt 的健康风险提示段落（第 150 行附近）之后，评分标准结束之前，插入：

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
【宏量营养素分析】
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

如果提供了蛋白质、碳水、脂肪数据，请在建议中分析：
• 蛋白质是否充足（减脂建议每日 50-80g，增重建议每日 80-120g）
• 碳水和脂肪比例是否合理
• 给出具体的食物调整建议（如"蛋白质偏低，建议增加鸡蛋或鸡胸肉"）
```

- [ ] **Step 3: 更新返回结构新增宏量数据**

将 prompt 中的 JSON 返回格式（第 164-169 行）从：

```
{
  "total": 分数（整数，0-100）,
  "estimatedIntake": 估算摄入热量（大卡，整数）,
  "comment": "简短评语（2-3句话）",
  "suggestions": "具体建议（如有健康风险必须提醒）"
}
```

替换为：

```
{
  "total": 分数（整数，0-100）,
  "estimatedIntake": 估算摄入热量（大卡，整数）,
  "totalProtein": 估算总蛋白质（g，浮点数，无数据时为0）,
  "totalCarbs": 估算总碳水（g，浮点数，无数据时为0）,
  "totalFat": 估算总脂肪（g，浮点数，无数据时为0）,
  "comment": "简短评语（2-3句话）",
  "suggestions": "具体建议（含宏量营养素分析和食物调整建议）"
}
```

将第 232-239 行的返回值从：

```js
      score: {
        total: Math.min(100, Math.max(0, scoreResult.total || 0)),
        estimatedIntake: scoreResult.estimatedIntake || 0,
        estimatedBurn: exerciseCalories,
        comment: scoreResult.comment || '',
        suggestions: scoreResult.suggestions || ''
      }
```

替换为：

```js
      score: {
        total: Math.min(100, Math.max(0, scoreResult.total || 0)),
        estimatedIntake: scoreResult.estimatedIntake || 0,
        estimatedBurn: exerciseCalories,
        totalProtein: parseFloat(scoreResult.totalProtein) || 0,
        totalCarbs: parseFloat(scoreResult.totalCarbs) || 0,
        totalFat: parseFloat(scoreResult.totalFat) || 0,
        comment: scoreResult.comment || '',
        suggestions: scoreResult.suggestions || ''
      }
```

- [ ] **Step 4: 验证**

上传并部署云函数，用测试数据调用验证返回格式正确。

- [ ] **Step 5: 提交**

```bash
git add cloudfunctions/aiScore/index.js
git commit -m "feat: enhance aiScore with macronutrient analysis

Pass per-food nutrition breakdown to scoring prompt,
add macros analysis guidance, return totalProtein/totalCarbs/totalFat."
```

---

### Task 7: 更新 score-modal 组件

**Files:**
- Modify: `miniprogram/components/score-modal/index.js`
- Modify: `miniprogram/components/score-modal/index.wxml`

- [ ] **Step 1: 更新组件 JS 默认值**

在 `index.js` 第 12 行 score 默认值中，添加宏量字段：

将：
```js
      value: {
        total: 0,
        estimatedIntake: 0,
        estimatedBurn: 0,
        comment: '',
        suggestions: ''
      }
```

替换为：
```js
      value: {
        total: 0,
        estimatedIntake: 0,
        estimatedBurn: 0,
        totalProtein: 0,
        totalCarbs: 0,
        totalFat: 0,
        comment: '',
        suggestions: ''
      }
```

- [ ] **Step 2: 更新组件模板添加宏量摘要行**

在 `index.wxml` 第 32 行（`</view>` 关闭 `data-section` 之前），在最后一个 `data-row`（估算消耗）之后插入：

```xml
        <view class="data-row macros-row" wx:if="{{score.totalProtein || score.totalCarbs || score.totalFat}}">
          <text class="macros-label">蛋白质 {{score.totalProtein}}g</text>
          <text class="macros-sep">|</text>
          <text class="macros-label">碳水 {{score.totalCarbs}}g</text>
          <text class="macros-sep">|</text>
          <text class="macros-label">脂肪 {{score.totalFat}}g</text>
        </view>
```

- [ ] **Step 3: 添加宏量摘要行样式**

读取 `miniprogram/components/score-modal/index.wxss`，在文件末尾追加：

```css
/* Macros summary row */
.macros-row {
  justify-content: center;
  gap: 12rpx;
  margin-top: 8rpx;
  padding-top: 8rpx;
  border-top: 1rpx solid #f3f4f6;
}

.macros-label {
  font-size: 24rpx;
  font-weight: 500;
  color: #92400e;
}

.macros-sep {
  font-size: 20rpx;
  color: #d1d5db;
}
```

- [ ] **Step 4: 提交**

```bash
git add miniprogram/components/score-modal/index.js miniprogram/components/score-modal/index.wxml miniprogram/components/score-modal/index.wxss
git commit -m "feat: display macronutrient summary in score modal"
```

---

### Task 8: 更新首页评分展示

**Files:**
- Modify: `miniprogram/pages/home/index.wxml`

- [ ] **Step 1: 在首页评分区域添加宏量摘要行**

在 `index.wxml` 第 91 行（`</view>` 关闭 `score-details` 之后），插入：

```xml
        <view class="score-macros" wx:if="{{todayScore.totalProtein || todayScore.totalCarbs || todayScore.totalFat}}">
          <text class="macros-text">蛋白质 {{todayScore.totalProtein}}g</text>
          <text class="macros-divider">|</text>
          <text class="macros-text">碳水 {{todayScore.totalCarbs}}g</text>
          <text class="macros-divider">|</text>
          <text class="macros-text">脂肪 {{todayScore.totalFat}}g</text>
        </view>
```

- [ ] **Step 2: 添加样式**

读取 `miniprogram/pages/home/index.wxss`，在文件末尾追加：

```css
/* Score macros summary */
.score-macros {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12rpx;
  margin-top: 16rpx;
  padding: 16rpx;
  background: #fffbeb;
  border-radius: 12rpx;
}

.macros-text {
  font-size: 24rpx;
  font-weight: 500;
  color: #92400e;
}

.macros-divider {
  font-size: 20rpx;
  color: #d1d5db;
}
```

- [ ] **Step 3: 提交**

```bash
git add miniprogram/pages/home/index.wxml miniprogram/pages/home/index.wxss
git commit -m "feat: show macronutrient summary in home page score section"
```

---

### Task 9: 更新打卡页 scoreResult 初始值

**Files:**
- Modify: `miniprogram/pages/checkin/index.js`

- [ ] **Step 1: 更新 scoreResult 初始值**

将 `index.js` 第 27-32 行的 scoreResult 从：

```js
    scoreResult: {
      total: 0,
      estimatedIntake: 0,
      estimatedBurn: 0,
      comment: '',
      suggestions: ''
    },
```

替换为：

```js
    scoreResult: {
      total: 0,
      estimatedIntake: 0,
      estimatedBurn: 0,
      totalProtein: 0,
      totalCarbs: 0,
      totalFat: 0,
      comment: '',
      suggestions: ''
    },
```

- [ ] **Step 2: 提交**

```bash
git add miniprogram/pages/checkin/index.js
git commit -m "fix: add macros fields to scoreResult initial value"
```

---

### Task 10: 端到端手动验证

- [ ] **Step 1: 验证 AI 识别流程**

在微信开发者工具中：
1. 进入打卡页，点击拍照识别上传一张食物图片
2. 确认 AI 返回后，食物名称、热量、宏量摘要行正确显示
3. 点击"展开详情"，确认每种食物的详细营养数据正确展示
4. 点击"收起"，确认交互正常

- [ ] **Step 2: 验证手动输入兜底**

1. 不拍照，手动输入"米饭、鸡蛋"
2. 点击其他区域触发失焦
3. 确认本地数据库自动填充营养数据和热量

- [ ] **Step 3: 验证 AI 评分**

1. 填写完整打卡数据并提交
2. 确认评分弹窗显示宏量营养素摘要行
3. 返回首页，确认评分区域显示宏量数据

- [ ] **Step 4: 验证旧数据兼容性**

1. 查看之前没有 items 字段的旧打卡记录
2. 确认不显示营养分解区域，只显示总热量
3. 确认不报错

- [ ] **Step 5: 部署云函数**

```bash
# 在微信开发者工具中上传并部署两个云函数
# 1. aiMealRecognize
# 2. aiScore
```
