// pages/setup/index.js
const { setupUserProfile, getCurrentUser } = require('../../utils/auth');
const { userDB } = require('../../utils/db');

Page({
  data: {
    form: {
      role: 'girl',
      startWeight: 50,
      targetWeight: 45,
      wish: ''
    },
    userInfo: null
  },

  onLoad() {
    const userInfo = wx.getStorageSync('userInfo');
    if (!userInfo) {
      wx.redirectTo({ url: '/pages/login/index' });
      return;
    }
    this.setData({ userInfo });
  },

  selectRole(e) {
    const role = e.currentTarget.dataset.role;
    const form = { ...this.data.form, role };

    // 根据角色设置默认体重
    if (role === 'girl') {
      form.startWeight = 50;
      form.targetWeight = 45;
    } else {
      form.startWeight = 60;
      form.targetWeight = 65;
    }

    this.setData({ form });
  },

  onStartWeightInput(e) {
    this.setData({
      'form.startWeight': parseFloat(e.detail.value) || 0
    });
  },

  onTargetWeightInput(e) {
    this.setData({
      'form.targetWeight': parseFloat(e.detail.value) || 0
    });
  },

  onWishInput(e) {
    this.setData({
      'form.wish': e.detail.value
    });
  },

  async handleSubmit() {
    const { form, userInfo } = this.data;

    if (!userInfo) {
      wx.showToast({ title: '请先登录', icon: 'none' });
      return;
    }

    if (!form.startWeight || !form.targetWeight) {
      wx.showToast({ title: '请填写体重信息', icon: 'none' });
      return;
    }

    try {
      wx.showLoading({ title: '保存中...' });

      // 保存用户档案
      const profile = await setupUserProfile(userInfo.uid, {
        name: userInfo.name || '匿名用户',
        ...form
      });

      // 保存到本地存储
      wx.setStorageSync('userProfile', profile);

      wx.hideLoading();

      // 检查是否有待处理的邀请
      const pendingInviteId = wx.getStorageSync('pendingInviteId');
      if (pendingInviteId) {
        wx.removeStorageSync('pendingInviteId');
        wx.redirectTo({ url: `/pages/invite-accept/index?inviteId=${pendingInviteId}` });
        return;
      }

      // 跳转到主页
      wx.redirectTo({ url: '/pages/home/index' });
    } catch (err) {
      wx.hideLoading();
      console.error('保存失败:', err);
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  }
});