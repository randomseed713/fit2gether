// pages/home/index.js
const { checkinDB, formatDate } = require('../../utils/db');

Page({
  data: {
    profile: null,
    hasPartner: false,
    todayCheckin: {
      water: 0,
      exercise: false,
      breakfast: { completed: false, food: '' },
      lunch: { completed: false, food: '' },
      dinner: { completed: false, food: '' },
      satiety: 0
    },
    todayScore: null,
    showRules: false,
    checkins: [],
    daysPassed: 1,
    meals: [
      { key: 'breakfast', label: '早餐' },
      { key: 'lunch', label: '午餐' },
      { key: 'dinner', label: '晚餐' }
    ]
  },

  onLoad() {
    this.loadUserData();
  },

  onShow() {
    this.loadUserData();
  },

  async loadUserData() {
    try {
      // 获取用户信息
      const userInfo = wx.getStorageSync('userInfo');
      const profile = wx.getStorageSync('userProfile');

      if (!userInfo) {
        wx.redirectTo({ url: '/pages/login/index' });
        return;
      }

      if (!profile) {
        wx.redirectTo({ url: '/pages/setup/index' });
        return;
      }

      // 获取打卡记录
      const checkins = await checkinDB.getAll(userInfo.uid);

      // 获取今日打卡（直接查询确保获取最新数据）
      const today = formatDate(new Date());
      const todayCheckin = await checkinDB.getByDate(userInfo.uid, today) || {
        water: 0,
        exercise: false,
        breakfast: { completed: false, food: '' },
        lunch: { completed: false, food: '' },
        dinner: { completed: false, food: '' },
        satiety: 0
      };

      // 计算天数
      let daysPassed = 1;
      if (checkins.length > 0) {
        const firstDate = checkins[checkins.length - 1].date;
        const diffMs = new Date(today) - new Date(firstDate);
        daysPassed = Math.max(1, Math.min(100, Math.floor(diffMs / (1000 * 60 * 60 * 24)) + 1));
      }

      // 检查是否有伴侣
      const hasPartner = !!(profile && profile.partnerId);

      this.setData({
        profile,
        checkins,
        todayCheckin,
        daysPassed,
        todayScore: todayCheckin.score || null,
        hasPartner
      });
    } catch (err) {
      console.error('加载数据失败:', err);
    }
  },

  goToCheckin() {
    wx.navigateTo({ url: '/pages/checkin/index' });
  },

  toggleRules() {
    this.setData({
      showRules: !this.data.showRules
    });
  }
});