// pages/checkin/index.js
const { checkinDB, formatDate } = require('../../utils/db');
const { calculateMeal } = require('../../utils/nutrition-db');

Page({
  data: {
    form: {
      date: formatDate(new Date()),
      weight: 0,
      water: 0,
      breakfast: { completed: false, food: '', calories: 0, imageFileIds: [], items: [], totalProtein: 0, totalCarbs: 0, totalFat: 0 },
      lunch: { completed: false, food: '', calories: 0, imageFileIds: [], items: [], totalProtein: 0, totalCarbs: 0, totalFat: 0 },
      dinner: { completed: false, food: '', calories: 0, imageFileIds: [], items: [], totalProtein: 0, totalCarbs: 0, totalFat: 0 },
      exercise: false,
      exerciseDetail: '',
      exerciseCalories: 0,
      satiety: 5
    },
    waterPercent: 0,
    mealConfig: [
      { key: 'breakfast', label: '早餐', emoji: '🌅' },
      { key: 'lunch', label: '午餐', emoji: '☀️' },
      { key: 'dinner', label: '晚餐', emoji: '🌙' }
    ],
    userInfo: null,
    existingCheckin: null,
    showScoreModal: false,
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
    recognizing: { breakfast: false, lunch: false, dinner: false },
    expanded: { breakfast: false, lunch: false, dinner: false }
  },

  onLoad() {
    const userInfo = wx.getStorageSync('userInfo');
    const profile = wx.getStorageSync('userProfile');

    if (!userInfo || !profile) {
      wx.redirectTo({ url: '/pages/login/index' });
      return;
    }

    this.setData({
      userInfo,
      'form.weight': profile.startWeight
    });

    this.loadExistingCheckin();
  },

  async loadExistingCheckin() {
    const { userInfo, form } = this.data;
    try {
      const existing = await checkinDB.getByDate(userInfo.uid, form.date);
      if (existing) {
        const normalizeMeal = (meal) => {
          if (!meal || typeof meal !== 'object') {
            return { completed: !!meal, food: '', calories: 0, imageFileIds: [], items: [], totalProtein: 0, totalCarbs: 0, totalFat: 0 };
          }
          // Backward compatibility: migrate imageFileId (string) to imageFileIds (array)
          let imageFileIds = meal.imageFileIds || [];
          if (imageFileIds.length === 0 && meal.imageFileId) {
            imageFileIds = [meal.imageFileId];
          }
          return {
            completed: meal.completed || false,
            food: meal.food || '',
            calories: meal.calories || 0,
            imageFileIds,
            items: meal.items || [],
            totalProtein: meal.totalProtein || 0,
            totalCarbs: meal.totalCarbs || 0,
            totalFat: meal.totalFat || 0
          };
        };
        this.setData({
          form: {
            ...form,
            ...existing,
            breakfast: normalizeMeal(existing.breakfast),
            lunch: normalizeMeal(existing.lunch),
            dinner: normalizeMeal(existing.dinner)
          },
          existingCheckin: existing,
          waterPercent: Math.min(100, (existing.water / 2000) * 100)
        });
      }
    } catch (err) {
      console.error('加载打卡记录失败:', err);
    }
  },

  onDateChange(e) {
    this.setData({
      'form.date': e.detail.value
    });
    this.loadExistingCheckin();
  },

  onWeightInput(e) {
    this.setData({
      'form.weight': parseFloat(e.detail.value) || 0
    });
  },

  onWaterInput(e) {
    const water = parseInt(e.detail.value) || 0;
    this.setData({
      'form.water': water,
      waterPercent: Math.min(100, (water / 2000) * 100)
    });
  },

  addWater(e) {
    const amount = parseInt(e.currentTarget.dataset.amount);
    const newWater = Math.max(0, this.data.form.water + amount);
    this.setData({
      'form.water': newWater,
      waterPercent: Math.min(100, (newWater / 2000) * 100)
    });
  },

  toggleMeal(e) {
    const key = e.currentTarget.dataset.key;
    const currentCompleted = this.data.form[key].completed;
    this.setData({
      [`form.${key}.completed`]: !currentCompleted
    });
  },

  onMealFoodInput(e) {
    const key = e.currentTarget.dataset.key;
    this.setData({
      [`form.${key}.food`]: e.detail.value
    });
  },

  deleteMealImage(e) {
    const key = e.currentTarget.dataset.key;
    const index = parseInt(e.currentTarget.dataset.index);
    const imageFileIds = [...this.data.form[key].imageFileIds];
    const removedId = imageFileIds.splice(index, 1)[0];
    if (removedId) {
      wx.cloud.deleteFile({ fileList: [removedId] }).catch(() => {});
    }
    const updates = { [`form.${key}.imageFileIds`]: imageFileIds };
    // Clear nutrition data when all images removed
    if (imageFileIds.length === 0) {
      updates[`form.${key}.food`] = '';
      updates[`form.${key}.calories`] = 0;
      updates[`form.${key}.items`] = [];
      updates[`form.${key}.totalProtein`] = 0;
      updates[`form.${key}.totalCarbs`] = 0;
      updates[`form.${key}.totalFat`] = 0;
    }
    this.setData(updates);
  },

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

  async uploadAndRecognize(key, tempFilePath) {
    this.setData({ [`recognizing.${key}`]: true });

    try {
      const uploadRes = await wx.cloud.uploadFile({
        cloudPath: `meal-images/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`,
        filePath: tempFilePath
      });

      const fileID = uploadRes.fileID;
      const imageFileIds = [...this.data.form[key].imageFileIds, fileID];
      this.setData({ [`form.${key}.imageFileIds`]: imageFileIds });

      const recognizeRes = await wx.cloud.callFunction({
        name: 'aiMealRecognize',
        data: { fileID }
      });

      if (recognizeRes.result && recognizeRes.result.success) {
        const { food, calories, items, totalProtein, totalCarbs, totalFat } = recognizeRes.result.data;
        // Merge with existing items from previous photos
        const existingItems = this.data.form[key].items || [];
        const mergedItems = [...existingItems, ...(items || [])];
        const existingFood = this.data.form[key].food;
        const mergedFood = existingFood ? `${existingFood}、${food}` : food;
        const mergedCalories = (this.data.form[key].calories || 0) + (calories || 0);
        const mergedProtein = (this.data.form[key].totalProtein || 0) + (totalProtein || 0);
        const mergedCarbs = (this.data.form[key].totalCarbs || 0) + (totalCarbs || 0);
        const mergedFat = (this.data.form[key].totalFat || 0) + (totalFat || 0);
        this.setData({
          [`form.${key}.food`]: mergedFood,
          [`form.${key}.calories`]: mergedCalories,
          [`form.${key}.items`]: mergedItems,
          [`form.${key}.totalProtein`]: Math.round(mergedProtein * 10) / 10,
          [`form.${key}.totalCarbs`]: Math.round(mergedCarbs * 10) / 10,
          [`form.${key}.totalFat`]: Math.round(mergedFat * 10) / 10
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

  onMealCaloriesInput(e) {
    const key = e.currentTarget.dataset.key;
    this.setData({
      [`form.${key}.calories`]: parseInt(e.detail.value) || 0
    });
  },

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

  toggleExercise() {
    this.setData({
      'form.exercise': !this.data.form.exercise
    });
  },

  onExerciseDetailInput(e) {
    this.setData({
      'form.exerciseDetail': e.detail.value
    });
  },

  onExerciseCaloriesInput(e) {
    this.setData({
      'form.exerciseCalories': parseInt(e.detail.value) || 0
    });
  },

  onSatietyChange(e) {
    this.setData({
      'form.satiety': parseFloat(e.detail.value)
    });
  },

  async handleSubmit() {
    const { userInfo, form } = this.data;

    if (!userInfo) {
      wx.showToast({ title: '请先登录', icon: 'none' });
      return;
    }

    // 记录用户是否实际输入了体重
    const userEnteredWeight = !!form.weight;

    // 体重不再是必填项，未输入时使用上一次的体重（仅用于保存到数据库）
    let weight = form.weight;
    if (!weight) {
      // 获取最近打卡记录中的体重
      const recentCheckins = await checkinDB.getRecent(userInfo.uid, 7);
      const lastCheckin = recentCheckins.find(c => c.date !== form.date);
      if (lastCheckin && lastCheckin.weight) {
        weight = lastCheckin.weight;
      } else {
        // 如果没有历史记录，使用用户档案中的初始体重
        const profile = wx.getStorageSync('userProfile');
        weight = profile?.startWeight || 0;
      }
    }

    // 如果最终还是没有体重数据，才提示用户
    if (!weight) {
      wx.showToast({ title: '请输入体重', icon: 'none' });
      return;
    }

    try {
      wx.showLoading({ title: '保存中...' });

      // 获取上次体重
      const recentCheckins = await checkinDB.getRecent(userInfo.uid, 7);
      const lastCheckin = recentCheckins.find(c => c.date !== form.date);
      const lastWeight = lastCheckin ? lastCheckin.weight : null;

      const checkinData = {
        userId: userInfo.uid,
        date: form.date,
        weight: parseFloat(weight),
        water: parseInt(form.water) || 0,
        breakfast: form.breakfast,
        lunch: form.lunch,
        dinner: form.dinner,
        exercise: !!form.exercise,
        exerciseDetail: form.exerciseDetail || '',
        exerciseCalories: parseInt(form.exerciseCalories) || 0,
        satiety: parseFloat(form.satiety) || 0
      };

      // 保存打卡数据
      await checkinDB.save(checkinData);

      wx.hideLoading();

      // 调用 AI 评分（用户没填体重时，不传体重数据给AI）
      const profile = wx.getStorageSync('userProfile');
      const aiCheckinData = { ...checkinData };
      let aiLastWeight = lastWeight;
      if (!userEnteredWeight) {
        delete aiCheckinData.weight;
        aiLastWeight = null; // 用户没填体重时，也不传上次体重
      }
      const scoreResult = await this.callAIScore(aiCheckinData, profile, aiLastWeight);

      if (scoreResult) {
        // 更新打卡记录，存入评分
        await checkinDB.updateByDate(userInfo.uid, form.date, { score: scoreResult });

        // 显示评分结果
        this.setData({
          scoreResult,
          showScoreModal: true
        });
      } else {
        wx.showToast({ title: '保存成功', icon: 'success' });
        setTimeout(() => {
          wx.navigateBack();
        }, 1500);
      }

    } catch (err) {
      wx.hideLoading();
      console.error('保存失败:', err);
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  },

  // 调用 AI 评分云函数
  async callAIScore(checkinData, userProfile, lastWeight) {
    try {
      wx.showLoading({ title: 'AI评分中...' });

      console.log('调用 AI 评分，参数:', JSON.stringify({ checkinData, userProfile, lastWeight }));

      const res = await wx.cloud.callFunction({
        name: 'aiScore',
        data: {
          checkinData,
          userProfile: {
            ...userProfile,
            lastWeight
          }
        }
      });

      wx.hideLoading();

      console.log('AI 评分返回:', JSON.stringify(res.result));

      if (res.result && res.result.success) {
        return res.result.score;
      } else {
        console.error('AI 评分失败:', res.result?.error);
        wx.showToast({
          title: res.result?.error || '评分失败',
          icon: 'none',
          duration: 2000
        });
        return null;
      }
    } catch (err) {
      wx.hideLoading();
      console.error('AI 评分调用异常:', err);
      wx.showToast({
        title: '评分服务异常: ' + (err.errMsg || err.message),
        icon: 'none',
        duration: 3000
      });
      return null;
    }
  },

  closeScoreModal() {
    this.setData({ showScoreModal: false });
    setTimeout(() => {
      wx.navigateBack();
    }, 300);
  }
});