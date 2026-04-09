# 三餐图片上传 + AI 卡路里识别

## 概述

为三餐打卡新增图片上传功能，调用 DashScope qwen-vl 多模态模型识别食物并估算卡路里，自动填入表单。

## 数据模型变更

每餐数据结构从：

```js
{ completed: boolean, food: string }
```

扩展为：

```js
{ completed: boolean, food: string, calories: number, imageFileId: string }
```

- `calories`: AI 估算的卡路里数值（kcal），用户可手动修改
- `imageFileId`: 微信云存储文件 ID，用于预览和传递给云函数

新增字段均可选，不影响已有打卡数据的兼容性。

## 新增云函数：aiMealRecognize

**职责**：接收图片文件 ID，调用 Kimi (kimi-k2.5) 多模态能力识别食物并返回名称和卡路里估算。

**输入**：

```js
{ fileID: string }  // 微信云存储文件 ID
```

**处理流程**：

1. 调用 `cloud.getTempFileURL` 获取图片临时访问 URL
2. 构建多模态 prompt，要求识别图片中的食物并估算总卡路里
3. 调用 DashScope API，模型使用 `kimi-k2.5`（与 aiScore 一致，支持多模态图片输入）
4. 解析返回的 JSON 结果

**输出**：

```js
{
  success: boolean,
   {
    food: string,     // 食物描述，如 "米饭、红烧肉、青菜"
    calories: number  // 估算总卡路里（kcal）
  }
}
```

**Prompt 设计**：

```
你是一位专业营养师。请识别图片中的食物，估算总热量。
返回 JSON 格式：{"food": "食物名称（多个用顿号分隔）", "calories": 估算总热量（整数，单位大卡）}
只返回 JSON，不要返回其他内容。
```

**API 调用格式**（DashScope 兼容模式，与 aiScore 一致）：

```js
{
  model: 'kimi-k2.5',
  messages: [{
    role: 'user',
    content: [
      { type: 'image_url', image_url: { url: tempImageUrl } },
      { type: 'text', text: prompt }
    ]
  }]
}
```

## UI 变更

### checkin/index.wxml

每餐展开区域（`meal-detail`）新增：

1. **拍照/选图按钮** - 在食物输入框上方
2. **图片缩略图** - 上传后显示，可点击重新选择
3. **loading 状态** - 识别中显示加载提示
4. **卡路里显示** - 在食物输入框下方，显示估算卡路里，可手动修改

布局顺序（从上到下）：

```
[拍照按钮 / 图片缩略图]
[食物输入框]（AI 自动填入）
[卡路里输入框]（AI 自动填入，可修改）
```

### checkin/index.js

新增方法：

- `chooseMealImage(e)`: 调用 `wx.chooseMedia` 选择图片
- `uploadAndRecognize(key, tempFilePath)`: 上传图片到云存储 + 调用云函数识别
- `onMealCaloriesInput(e)`: 手动修改卡路里输入

新增 data：

```js
recognizing: { breakfast: false, lunch: false, dinner: false }  // loading 状态
```

### checkin/index.wxss

新增样式：

- `.meal-image-btn` - 拍照按钮
- `.meal-image-preview` - 图片缩略图容器
- `.meal-calories-input` - 卡路里输入框
- `.meal-recognizing` - loading 状态

## 对 aiScore 的影响

现有 aiScore 云函数的 prompt 已经基于 food 文字描述估算卡路里。新增 calories 字段后：

- 如果用户上传了图片并有 AI 估算的卡路里，将 calories 值也传递给 aiScore
- aiScore prompt 中增加每餐的卡路里信息，使评分更准确
- 修改 prompt 中餐食描述部分，加入卡路里数据

## 文件变更清单

| 文件 | 操作 |
|------|------|
| `cloudfunctions/aiMealRecognize/index.js` | 新建 |
| `cloudfunctions/aiMealRecognize/package.json` | 新建 |
| `cloudfunctions/aiMealRecognize/config.json` | 新建 |
| `miniprogram/pages/checkin/index.js` | 修改 |
| `miniprogram/pages/checkin/index.wxml` | 修改 |
| `miniprogram/pages/checkin/index.wxss` | 修改 |
| `cloudfunctions/aiScore/index.js` | 修改（prompt 加入卡路里） |

## 兼容性

- 新增字段均可选，已有打卡数据无需迁移
- 不上传图片时，行为与当前完全一致
- calories 字段为 0 或空时，aiScore 按原逻辑从文字估算
