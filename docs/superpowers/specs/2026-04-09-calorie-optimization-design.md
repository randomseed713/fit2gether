# 卡路里计算功能优化设计

参考: [calorie-detective v1.0.2](https://github.com/openclaw/skills/blob/main/skills/aaa2531349/calorie/)

## 概述

增强卡路里计算系统，支持每种食物的详细营养分解、宏量营养素追踪（蛋白质/碳水/脂肪）、本地食物营养数据库兜底/校验，以及基于营养数据的 AI 评分建议优化。

## 1. 数据模型变更

### 每餐数据结构（breakfast/lunch/dinner）

当前:
```js
{ completed: boolean, food: string, calories: number, imageFileId: string }
```

新增（向后兼容，新字段为增量添加）:
```js
{
  completed: boolean,
  food: string,               // "米饭、红烧肉、青菜"（不变）
  calories: number,           // 总热量（不变）
  imageFileId: string,        // （不变）
  items: [                    // 新增：每种食物的详细分解
    {
      name: string,           // "米饭"
      calories: number,       // 195
      protein: number,        // 4.1 (g)
      carbs: number,          // 42 (g)
      fat: number,            // 0.5 (g)
      serving: string         // "1碗(150g)"
    }
  ],
  totalProtein: number,       // 新增：本餐总蛋白质 (g)
  totalCarbs: number,         // 新增：本餐总碳水 (g)
  totalFat: number            // 新增：本餐总脂肪 (g)
}
```

旧记录没有 `items` 字段时，UI 回退到只显示总热量（与当前行为一致）。

## 2. 云函数：aiMealRecognize 增强

### Prompt 变更

将当前返回 `{food, calories}` 的 prompt 替换为请求每种食物详细营养分解的 prompt：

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

### 返回结构变更

```js
{
  success: true,
   {
    food: "米饭、红烧肉、青菜",     // 向后兼容
    calories: 445,                   // 向后兼容
    items: [                         // 新增
      { name: "米饭", calories: 195, protein: 4.1, carbs: 42, fat: 0.5, serving: "1碗(150g)" },
      ...
    ],
    totalProtein: 30.1,              // 新增
    totalCarbs: 47,                  // 新增
    totalFat: 15.5                   // 新增
  }
}
```

`food` 字段由所有食物名称用顿号连接生成。`calories` 字段等于 `totalCalories`。确保与现有调用方的向后兼容。

## 3. 本地食物营养数据库

### 新建文件：`miniprogram/utils/nutrition-db.js`

从 calorie-detective 的 `calorie_calculator.py` 移植数据和逻辑：

**数据** - `COMMON_FOODS` 字典（每 100g），直接来自 Python 源码：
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

**函数** - 从 `NutritionCalculator` 类移植：

```js
// 模糊匹配食物名称
// 优先精确匹配，其次子串匹配，最后返回默认估算值
findFood(name) -> { calories, protein, carbs, fat } | null

// 解析中文份量描述为倍数（基于 100g）
// "1碗" -> 1.5, "1盘" -> 2.0, "1个" -> 1.0, "100克" -> 1.0
parseServing(serving) -> number

// 计算单个食物的营养数据（含份量）
calculateNutrition(foodName, serving) -> { calories, protein, carbs, fat }

// 计算整餐的营养数据（多种食物）
calculateMeal(foods: [{name, serving}]) -> { items: [...], totalCalories, totalProtein, totalCarbs, totalFat }
```

**使用场景：**
1. AI 识别失败 -> 用户手动输入食物名称 -> 本地数据库估算营养数据
2. AI 返回数据但没有 items 分解 -> 本地数据库提供兜底分解

## 4. 前端：打卡页 UI 变更

### 每餐卡片增强

在现有食物名称和热量输入下方，新增可折叠的营养分解区域。

**收起状态（默认）：**
- 一行宏量营养素摘要：`蛋白质 30.1g | 碳水 47g | 脂肪 15.5g`
- 展开按钮：`[展开详情]`
- 仅在 `items` 数组存在且非空时显示

**展开状态：**
- 每种食物一行：名称、份量、热量
- 下方小字：蛋白质/碳水/脂肪
- 收起按钮：`[收起]`

**兜底行为：**
- 没有 `items` 数据（旧记录、无匹配的手动输入）：只显示总热量，不显示展开按钮
- 手动输入食物名称且本地数据库匹配成功：显示估算分解，标注"估算值"

### `uploadAndRecognize()` 数据流变更

当前设置 `food` 和 `calories`。更新后同时设置 `items`、`totalProtein`、`totalCarbs`、`totalFat`。

### 手动输入兜底处理

用户手动输入食物名称且未经过 AI 识别时，在失焦/提交时通过 `nutrition-db.js` 查找本地数据库，填充估算营养数据。

## 5. 云函数：aiScore 增强

### 输入数据变更

将每餐的 `items` 和宏量营养素传递给评分 prompt。每餐的 prompt 描述从：

```
- 早餐：已完成，米饭、鸡蛋，约300大卡
```

变为：

```
- 早餐：已完成，米饭(1碗150g, 195大卡)、鸡蛋(1个, 155大卡)，共350大卡
  蛋白质 15.7g | 碳水 29.1g | 脂肪 11.3g
```

### Prompt 新增内容

新增一段指导 AI 分析宏量营养素平衡并给出针对性建议（如"蛋白质摄入偏低，建议增加鸡蛋/鸡胸肉"）。

### 返回结构变更

在 score 对象中新增宏量营养素汇总：

```js
{
  total: 85,
  estimatedIntake: 1200,
  estimatedBurn: 250,
  totalProtein: 65.2,       // 新增
  totalCarbs: 120,           // 新增
  totalFat: 35.5,            // 新增
  comment: "...",
  suggestions: "..."
}
```

评分标准（60+20+20 分值结构）保持不变。增强的是 AI 评语和建议的质量和针对性。

## 6. 评分弹窗和首页展示

### score-modal 组件

在现有"预估摄入/预估消耗"下方新增宏量营养素摘要行：

```
预估摄入: 1200 大卡  |  预估消耗: 250 大卡
蛋白质 65.2g  |  碳水 120g  |  脂肪 35.5g     <- 新增
```

组件属性更新：在 `score` 对象中新增 `totalProtein`、`totalCarbs`、`totalFat`。

### 首页

在 AI 评分区域的数据概览中，新增同样的宏量营养素摘要行，与 score-modal 保持一致。

## 7. 需要变更的文件

| 文件 | 变更内容 |
|------|----------|
| `cloudfunctions/aiMealRecognize/index.js` | 增强 prompt，丰富返回结构 |
| `cloudfunctions/aiScore/index.js` | 增强 prompt 含宏量营养素，返回值新增宏量数据 |
| `miniprogram/utils/nutrition-db.js` | **新建** - 本地食物数据库 + 计算函数 |
| `miniprogram/pages/checkin/index.js` | 处理新数据字段、手动输入兜底、展开/收起状态 |
| `miniprogram/pages/checkin/index.wxml` | 营养分解 UI、展开/收起切换 |
| `miniprogram/pages/checkin/index.wxss` | 营养分解区域样式 |
| `miniprogram/components/score-modal/index.js` | 接受 score 属性中的宏量数据 |
| `miniprogram/components/score-modal/index.wxml` | 显示宏量营养素摘要行 |
| `miniprogram/pages/home/index.wxml` | 评分区域显示宏量营养素摘要 |
| `miniprogram/pages/checkin/index.js` (normalizeMeal) | 处理 `items`、`totalProtein`、`totalCarbs`、`totalFat` 的旧数据兼容 |

## 8. 向后兼容性

- 所有新字段为增量添加；现有数据继续正常工作
- `food` 和 `calories` 字段保持原始格式不变
- 打卡页的 `normalizeMeal()` 为新字段设置默认值（空数组/零）
- UI 仅在 `items` 存在时才渲染营养分解
- aiScore prompt 优雅处理缺失的宏量数据（回退到当前行为）
