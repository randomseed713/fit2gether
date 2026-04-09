# Meal Image Upload + AI Calorie Recognition Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Allow users to upload a photo for each meal, call Kimi AI to recognize food and estimate calories, auto-fill the form fields.

**Architecture:** New cloud function `aiMealRecognize` handles image recognition via DashScope kimi-k2.5 multimodal API. The checkin page adds image upload UI per meal, calls the cloud function on upload, and auto-fills food + calories fields. Existing `aiScore` prompt is updated to include per-meal calorie data when available.

**Tech Stack:** WeChat Mini Program, WeChat Cloud Functions, DashScope API (kimi-k2.5 multimodal)

---

## File Structure

| File | Action | Responsibility |
|------|--------|---------------|
| `cloudfunctions/aiMealRecognize/index.js` | Create | Cloud function: receive fileID, get temp URL, call kimi-k2.5, return food + calories |
| `cloudfunctions/aiMealRecognize/package.json` | Create | Package metadata |
| `cloudfunctions/aiMealRecognize/config.json` | Create | Environment variables (DASHSCOPE_API_KEY) |
| `miniprogram/pages/checkin/index.wxml` | Modify | Add image upload button, preview, calories input per meal |
| `miniprogram/pages/checkin/index.js` | Modify | Add chooseMealImage, uploadAndRecognize, onMealCaloriesInput methods |
| `miniprogram/pages/checkin/index.wxss` | Modify | Add styles for image button, preview, calories input, loading state |
| `cloudfunctions/aiScore/index.js` | Modify | Include per-meal calories in prompt when available |

---

### Task 1: Create aiMealRecognize Cloud Function

**Files:**
- Create: `cloudfunctions/aiMealRecognize/index.js`
- Create: `cloudfunctions/aiMealRecognize/package.json`
- Create: `cloudfunctions/aiMealRecognize/config.json`

- [ ] **Step 1: Create package.json**

```json
{
  "name": "aiMealRecognize",
  "version": "1.0.0",
  "description": "AI meal image recognition cloud function",
  "main": "index.js",
  "dependencies": {}
}
```

- [ ] **Step 2: Create config.json**

```json
{
  "permissions": {
    "openapi": []
  },
  "envVariables": {
    "DASHSCOPE_API_KEY": "sk-a70fcedd33cb4504b8375d999ac49a5c"
  },
  "triggers": [],
  "timeout": 30
}
```

- [ ] **Step 3: Create index.js**

```js
/**
 * AI meal image recognition cloud function
 * Receives a cloud storage fileID, calls DashScope kimi-k2.5 multimodal API
 * to recognize food and estimate calories.
 */

function httpRequest(url, options) {
  return new Promise((resolve, reject) => {
    const https = require('https');
    const urlObj = new URL(url);

    const req = https.request({
      hostname: urlObj.hostname,
      path: urlObj.pathname + urlObj.search,
      method: options.method || 'GET',
      headers: options.headers || {}
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve({ statusCode: res.statusCode, body: data });
        } else {
          reject(new Error(`HTTP ${res.statusCode}: ${data}`));
        }
      });
    });

    req.on('error', reject);

    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}

exports.main = async (event, context) => {
  const { fileID } = event;

  if (!fileID) {
    return { success: false, error: 'Missing fileID' };
  }

  try {
    // Get temporary URL for the image
    const cloud = require('wx-server-sdk');
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

    const tempUrlResult = await cloud.getTempFileURL({
      fileList: [fileID]
    });

    const fileInfo = tempUrlResult.fileList[0];
    if (fileInfo.status !== 0 || !fileInfo.tempFileURL) {
      return { success: false, error: 'Failed to get temp URL' };
    }

    const imageUrl = fileInfo.tempFileURL;
    console.log('Image temp URL obtained:', imageUrl.substring(0, 80));

    const prompt = `你是一位专业营养师。请识别图片中的食物，估算总热量。
返回 JSON 格式：{"food": "食物名称（多个用顿号分隔）", "calories": 估算总热量（整数，单位大卡）}
只返回 JSON，不要返回其他内容。`;

    const apiKey = process.env.DASHSCOPE_API_KEY || 'sk-a70fcedd33cb4504b8375d999ac49a5c';

    const response = await httpRequest('https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'kimi-k2.5',
        messages: [{
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: imageUrl } },
            { type: 'text', text: prompt }
          ]
        }]
      })
    });

    console.log('API response status:', response.statusCode);

    const result = JSON.parse(response.body);
    const responseText = result.choices?.[0]?.message?.content || '';
    console.log('Model response:', responseText);

    // Parse JSON from response
    let parsed;
    let jsonStr = responseText;
    if (jsonStr.includes('```json')) {
      jsonStr = jsonStr.replace(/```json\s*/g, '').replace(/```\s*/g, '');
    } else if (jsonStr.includes('```')) {
      jsonStr = jsonStr.replace(/```\s*/g, '');
    }

    const jsonMatch = jsonStr.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      parsed = JSON.parse(jsonMatch[0]);
    } else {
      return { success: false, error: 'Failed to parse AI response', rawResponse: responseText };
    }

    return {
      success: true,
       {
        food: parsed.food || '',
        calories: parseInt(parsed.calories) || 0
      }
    };

  } catch (err) {
    console.error('AI meal recognition failed:', err);
    return { success: false, error: err.message || 'Recognition service error' };
  }
};
```

- [ ] **Step 4: Commit**

```bash
git add cloudfunctions/aiMealRecognize/
git commit -m "feat: add aiMealRecognize cloud function for meal image recognition"
```

---

### Task 2: Update Checkin Page UI (WXML)

**Files:**
- Modify: `miniprogram/pages/checkin/index.wxml:52-74`

- [ ] **Step 1: Replace the meal card template**

Replace the `meal-detail` section (lines 64-72) inside the `wx:for` loop with the expanded version that includes image upload, preview, and calories input. The full meal card block becomes:

```xml
<view class="meal-card" wx:for="{{mealConfig}}" wx:key="key">
  <view class="meal-header">
    <text class="meal-emoji">{{item.emoji}}</text>
    <text class="meal-name">{{item.label}}</text>
    <view
      class="meal-check {{form[item.key].completed ? 'checked' : ''}}"
      bindtap="toggleMeal"
      data-key="{{item.key}}"
    >
      <text wx:if="{{form[item.key].completed}}">✓</text>
    </view>
  </view>
  <view class="meal-detail" wx:if="{{form[item.key].completed}}">
    <!-- Image upload -->
    <view class="meal-image-area">
      <view
        wx:if="{{!form[item.key].imageFileId}}"
        class="meal-image-btn"
        bindtap="chooseMealImage"
        data-key="{{item.key}}"
      >
        <text class="meal-image-btn-icon">+</text>
        <text class="meal-image-btn-text">拍照识别</text>
      </view>
      <view wx:else class="meal-image-preview-wrap">
        <image
          class="meal-image-preview"
          src="{{form[item.key].imageFileId}}"
          mode="aspectFill"
          bindtap="chooseMealImage"
          data-key="{{item.key}}"
        />
        <view class="meal-image-retake" bindtap="chooseMealImage" data-key="{{item.key}}">
          <text>重拍</text>
        </view>
      </view>
    </view>
    <!-- Recognizing loading -->
    <view wx:if="{{recognizing[item.key]}}" class="meal-recognizing">
      <text class="meal-recognizing-text">AI 识别中...</text>
    </view>
    <!-- Food input -->
    <input
      class="meal-food-input"
      value="{{form[item.key].food}}"
      bindinput="onMealFoodInput"
      data-key="{{item.key}}"
      placeholder="吃了什么？"
    />
    <!-- Calories input -->
    <view wx:if="{{form[item.key].food || form[item.key].calories}}" class="meal-calories-row">
      <text class="meal-calories-label">热量</text>
      <input
        class="meal-calories-input"
        type="number"
        value="{{form[item.key].calories}}"
        bindinput="onMealCaloriesInput"
        data-key="{{item.key}}"
        placeholder="大卡"
      />
      <text class="meal-calories-unit">kcal</text>
    </view>
  </view>
</view>
```

- [ ] **Step 2: Commit**

```bash
git add miniprogram/pages/checkin/index.wxml
git commit -m "feat: add meal image upload and calories UI to checkin page"
```

---

### Task 3: Update Checkin Page Logic (JS)

**Files:**
- Modify: `miniprogram/pages/checkin/index.js`

- [ ] **Step 1: Update initial data**

Add `recognizing` state and update meal default structure. In the `data` object, change meal defaults to include `calories` and `imageFileId`:

```js
form: {
  date: formatDate(new Date()),
  weight: 0,
  water: 0,
  breakfast: { completed: false, food: '', calories: 0, imageFileId: '' },
  lunch: { completed: false, food: '', calories: 0, imageFileId: '' },
  dinner: { completed: false, food: '', calories: 0, imageFileId: '' },
  exercise: false,
  exerciseDetail: '',
  exerciseCalories: 0,
  satiety: 5
},
```

Add after `scoreResult` in data:

```js
recognizing: { breakfast: false, lunch: false, dinner: false }
```

- [ ] **Step 2: Add chooseMealImage method**

Add after `onMealFoodInput` method:

```js
chooseMealImage(e) {
  const key = e.currentTarget.dataset.key;
  wx.chooseMedia({
    count: 1,
    mediaType: ['image'],
    sourceType: ['album', 'camera'],
    camera: 'back',
    success: (res) => {
      const tempFilePath = res.tempFiles[0].tempFilePath;
      this.uploadAndRecognize(key, tempFilePath);
    }
  });
},
```

- [ ] **Step 3: Add uploadAndRecognize method**

Add after `chooseMealImage`:

```js
async uploadAndRecognize(key, tempFilePath) {
  this.setData({ [`recognizing.${key}`]: true });

  try {
    // Upload to cloud storage
    const uploadRes = await wx.cloud.uploadFile({
      cloudPath: `meal-images/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`,
      filePath: tempFilePath
    });

    const fileID = uploadRes.fileID;
    this.setData({ [`form.${key}.imageFileId`]: fileID });

    // Call AI recognition
    const recognizeRes = await wx.cloud.callFunction({
      name: 'aiMealRecognize',
      data: { fileID }
    });

    if (recognizeRes.result && recognizeRes.result.success) {
      const { food, calories } = recognizeRes.result.data;
      this.setData({
        [`form.${key}.food`]: food,
        [`form.${key}.calories`]: calories
      });
    } else {
      console.error('AI recognition failed:', recognizeRes.result?.error);
      wx.showToast({ title: '识别失败，请手动输入', icon: 'none' });
    }
  } catch (err) {
    console.error('Upload or recognition error:', err);
    wx.showToast({ title: '识别失败，请手动输入', icon: 'none' });
  } finally {
    this.setData({ [`recognizing.${key}`]: false });
  }
},
```

- [ ] **Step 4: Add onMealCaloriesInput method**

Add after `uploadAndRecognize`:

```js
onMealCaloriesInput(e) {
  const key = e.currentTarget.dataset.key;
  this.setData({
    [`form.${key}.calories`]: parseInt(e.detail.value) || 0
  });
},
```

- [ ] **Step 5: Commit**

```bash
git add miniprogram/pages/checkin/index.js
git commit -m "feat: add meal image upload and AI recognition logic"
```

---

### Task 4: Update Checkin Page Styles (WXSS)

**Files:**
- Modify: `miniprogram/pages/checkin/index.wxss`

- [ ] **Step 1: Add new styles**

Append the following styles at the end of `checkin/index.wxss`:

```css
/* Meal image upload */
.meal-image-area {
  margin-bottom: 16rpx;
}

.meal-image-btn {
  width: 100%;
  height: 160rpx;
  background: #f3f4f6;
  border: 4rpx dashed #d1d5db;
  border-radius: 16rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8rpx;
}

.meal-image-btn-icon {
  font-size: 48rpx;
  color: #9ca3af;
  font-weight: 300;
  line-height: 1;
}

.meal-image-btn-text {
  font-size: 24rpx;
  color: #9ca3af;
}

.meal-image-preview-wrap {
  position: relative;
  width: 200rpx;
  height: 200rpx;
}

.meal-image-preview {
  width: 200rpx;
  height: 200rpx;
  border-radius: 16rpx;
}

.meal-image-retake {
  position: absolute;
  bottom: 0;
  left: 0;
  width: 200rpx;
  height: 56rpx;
  background: rgba(0, 0, 0, 0.5);
  border-radius: 0 0 16rpx 16rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 22rpx;
}

/* Recognizing loading */
.meal-recognizing {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16rpx;
  margin-bottom: 12rpx;
}

.meal-recognizing-text {
  font-size: 24rpx;
  color: #f59e0b;
  font-weight: 500;
}

/* Calories input */
.meal-calories-row {
  display: flex;
  align-items: center;
  gap: 12rpx;
  margin-top: 12rpx;
}

.meal-calories-label {
  font-size: 24rpx;
  color: #6b7280;
  white-space: nowrap;
}

.meal-calories-input {
  flex: 1;
  height: 64rpx;
  background: #fff;
  border-radius: 12rpx;
  padding: 0 16rpx;
  font-size: 28rpx;
  font-weight: bold;
  color: #f43f5e;
}

.meal-calories-unit {
  font-size: 24rpx;
  color: #9ca3af;
  white-space: nowrap;
}
```

- [ ] **Step 2: Commit**

```bash
git add miniprogram/pages/checkin/index.wxss
git commit -m "feat: add meal image upload and calories styles"
```

---

### Task 5: Update aiScore to Include Per-Meal Calories

**Files:**
- Modify: `cloudfunctions/aiScore/index.js:56-63`

- [ ] **Step 1: Update meal data extraction**

Replace lines 56-63 in `cloudfunctions/aiScore/index.js`:

From:
```js
    const breakfastStatus = checkinData.breakfast?.completed ? '已完成' : '未完成';
    const breakfastFood = checkinData.breakfast?.food || '未记录';
    const lunchStatus = checkinData.lunch?.completed ? '已完成' : '未完成';
    const lunchFood = checkinData.lunch?.food || '未记录';
    const dinnerStatus = checkinData.dinner?.completed ? '已完成' : '未完成';
    const dinnerFood = checkinData.dinner?.food || '未记录';
```

To:
```js
    const breakfastStatus = checkinData.breakfast?.completed ? '已完成' : '未完成';
    const breakfastFood = checkinData.breakfast?.food || '未记录';
    const breakfastCal = checkinData.breakfast?.calories ? `，约${checkinData.breakfast.calories}大卡` : '';
    const lunchStatus = checkinData.lunch?.completed ? '已完成' : '未完成';
    const lunchFood = checkinData.lunch?.food || '未记录';
    const lunchCal = checkinData.lunch?.calories ? `，约${checkinData.lunch.calories}大卡` : '';
    const dinnerStatus = checkinData.dinner?.completed ? '已完成' : '未完成';
    const dinnerFood = checkinData.dinner?.food || '未记录';
    const dinnerCal = checkinData.dinner?.calories ? `，约${checkinData.dinner.calories}大卡` : '';
```

- [ ] **Step 2: Update prompt meal lines**

Replace the meal lines in the prompt template:

From:
```
- 早餐：${breakfastStatus}，${breakfastFood}
- 午餐：${lunchStatus}，${lunchFood}
- 晚餐：${dinnerStatus}，${dinnerFood}
```

To:
```
- 早餐：${breakfastStatus}，${breakfastFood}${breakfastCal}
- 午餐：${lunchStatus}，${lunchFood}${lunchCal}
- 晚餐：${dinnerStatus}，${dinnerFood}${dinnerCal}
```

- [ ] **Step 3: Commit**

```bash
git add cloudfunctions/aiScore/index.js
git commit -m "feat: include per-meal calories in AI scoring prompt"
```

---

### Task 6: Manual Verification

- [ ] **Step 1: Deploy aiMealRecognize cloud function**

In WeChat Developer Tools, right-click `cloudfunctions/aiMealRecognize` and select "Upload and Deploy: Cloud Install Dependencies".

- [ ] **Step 2: Deploy updated aiScore cloud function**

In WeChat Developer Tools, right-click `cloudfunctions/aiScore` and select "Upload and Deploy: Cloud Install Dependencies".

- [ ] **Step 3: Test image upload flow**

1. Open checkin page
2. Toggle breakfast to completed
3. Tap the "拍照识别" button
4. Take a photo of food or select from album
5. Verify: loading indicator shows "AI 识别中..."
6. Verify: after recognition, food name auto-fills in input
7. Verify: calories value appears below food input
8. Verify: image thumbnail shows with "重拍" overlay

- [ ] **Step 4: Test manual override**

1. After AI fills in food and calories
2. Edit the food name manually - verify it saves
3. Edit the calories number manually - verify it saves
4. Submit the checkin and verify AI score reflects the calorie data

- [ ] **Step 5: Test without image (backward compatibility)**

1. Toggle lunch to completed
2. Type food name manually without uploading image
3. Submit - verify everything works as before
4. Verify no errors in console

- [ ] **Step 6: Test error handling**

1. Upload a non-food image (e.g., screenshot)
2. Verify: toast shows "识别失败，请手动输入"
3. Verify: user can still manually type food and calories
