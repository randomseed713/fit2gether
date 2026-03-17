// pages/login/index.js
const { userDB } = require('../../utils/db');

Page({
  data: {
    loading: false
  },

  onLoad() {
    this.checkLoginStatus();
  },

  async checkLoginStatus() {
    const userInfo = wx.getStorageSync('userInfo');
    if (userInfo) {
      const profile = await userDB.get(userInfo.uid);
      if (profile) {
        wx.setStorageSync('userProfile', profile);
        wx.redirectTo({ url: '/pages/home/index' });
      } else {
        wx.redirectTo({ url: '/pages/setup/index' });
      }
    }
  },

  async handleLogin() {
    if (this.data.loading) return;

    try {
      // 1. 先同步获取用户信息（必须在点击事件中立即调用）
      const userInfo = await this.getUserInfoSync();

      this.setData({ loading: true });
      wx.showLoading({ title: '初始化中...' });

      // 2. 获取 openid
      let uid = 'user_' + Date.now();
      try {
        const openIdRes = await wx.cloud.callFunction({
          name: 'quickstartFunctions',
          data: { type: 'getOpenId' }
        });
        uid = openIdRes.result.openid;
      } catch (e) {
        console.log('获取 openid 失败，使用临时 uid:', e);
      }

      // 3. 初始化数据库集合
      try {
        await wx.cloud.callFunction({
          name: 'quickstartFunctions',
          data: { type: 'createCollection' }
        });
      } catch (e) {
        console.log('创建集合:', e);
      }

      // 4. 保存用户信息
      const userData = {
        uid,
        name: userInfo.nickName,
        avatar: userInfo.avatarUrl
      };
      wx.setStorageSync('userInfo', userData);

      // 5. 检查用户档案
      const profile = await userDB.get(uid);
      wx.hideLoading();
      this.setData({ loading: false });

      if (profile) {
        wx.setStorageSync('userProfile', profile);
        wx.redirectTo({ url: '/pages/home/index' });
      } else {
        wx.redirectTo({ url: '/pages/setup/index' });
      }
    } catch (err) {
      wx.hideLoading();
      this.setData({ loading: false });
      console.error('登录失败:', err);

      if (err.errMsg && err.errMsg.includes('getUserProfile')) {
        wx.showToast({ title: '请点击授权', icon: 'none' });
      } else {
        wx.showToast({ title: '登录失败', icon: 'none' });
      }
    }
  },

  // 同步获取用户信息（必须在点击回调中立即调用）
  getUserInfoSync() {
    return new Promise((resolve, reject) => {
      wx.getUserProfile({
        desc: '用于完善用户资料',
        success: (res) => {
          resolve(res.userInfo);
        },
        fail: (err) => {
          reject(err);
        }
      });
    });
  }
});