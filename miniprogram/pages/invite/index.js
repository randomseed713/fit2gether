// pages/invite/index.js
const { inviteDB, userDB, initCollections } = require('../../utils/db');

Page({
  data: {
    invite: null,
    profile: null,
    partnerProfile: null,
    countdown: '',
    countdownTimer: null,
    showRemovePartnerModal: false
  },

  onLoad() {
    this.loadUserData();
  },

  onShow() {
    this.loadUserData();
  },

  onUnload() {
    // 清除定时器
    if (this.data.countdownTimer) {
      clearInterval(this.data.countdownTimer);
    }
  },

  async loadUserData() {
    try {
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

      this.setData({ profile });

      // 获取用户发出的最新邀请
      const invite = await inviteDB.getMyInvite(userInfo.uid);

      // 如果邀请已接受，获取伴侣信息
      let partnerProfile = null;
      if (invite && invite.status === 'accepted') {
        partnerProfile = await userDB.get(invite.inviteeId);
      }

      this.setData({ invite, partnerProfile });

      // 如果是等待状态，启动倒计时
      if (invite && invite.status === 'pending') {
        this.startCountdown(invite.expiresAt);
      }
    } catch (err) {
      console.error('加载数据失败:', err);
      wx.showToast({ title: '加载失败', icon: 'none' });
    }
  },

  startCountdown(expiresAt) {
    // 清除旧定时器
    if (this.data.countdownTimer) {
      clearInterval(this.data.countdownTimer);
    }

    const updateCountdown = () => {
      const now = new Date();
      const expire = new Date(expiresAt);
      const diff = expire - now;

      if (diff <= 0) {
        clearInterval(this.data.countdownTimer);
        this.setData({ countdown: '已过期' });
        // 刷新数据
        this.loadUserData();
        return;
      }

      const hours = Math.floor(diff / (1000 * 60 * 60));
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((diff % (1000 * 60)) / 1000);

      this.setData({
        countdown: `${hours}小时${minutes}分${seconds}秒`
      });
    };

    updateCountdown();
    const timer = setInterval(updateCountdown, 1000);
    this.setData({ countdownTimer: timer });
  },

  async handleCreateInvite() {
    const { profile } = this.data;
    const userInfo = wx.getStorageSync('userInfo');

    if (!userInfo || !profile) {
      wx.showToast({ title: '请先完善资料', icon: 'none' });
      return;
    }

    try {
      wx.showLoading({ title: '创建邀请...' });

      // 确保集合已初始化
      await initCollections();

      // 检查是否有进行中的邀请
      const existingInvite = await inviteDB.getMyInvite(userInfo.uid);
      if (existingInvite && existingInvite.status === 'pending') {
        wx.hideLoading();
        wx.showModal({
          title: '提示',
          content: '你有一个待接受的邀请，是否取消并发新邀请？',
          success: async (res) => {
            if (res.confirm) {
              wx.showLoading({ title: '创建邀请...' });
              await inviteDB.cancel(existingInvite._id, userInfo.uid);
              await this.doCreateInvite(userInfo, profile);
            }
          }
        });
        return;
      }

      await this.doCreateInvite(userInfo, profile);
    } catch (err) {
      wx.hideLoading();
      console.error('创建邀请失败:', err);

      // 如果是集合不存在的错误，给出更明确的提示
      if (err.errCode === -502005) {
        wx.showModal({
          title: '需要初始化',
          content: '邀请功能需要先在云开发控制台创建 invitations 集合，或重新部署 quickstartFunctions 云函数',
          showCancel: false
        });
      } else {
        wx.showToast({ title: '创建失败，请重试', icon: 'none' });
      }
    }
  },

  async doCreateInvite(userInfo, profile) {
    // 创建邀请
    await inviteDB.create({
      id: userInfo.uid,
      name: profile.name || userInfo.name || '匿名用户',
      avatar: userInfo.avatar || '',
      role: profile.role
    });

    wx.hideLoading();

    // 刷新数据
    await this.loadUserData();

    // 直接触发分享
    this.handleShare();
  },

  handleShare() {
    // 分享需要用户主动触发，这里只显示提示
    wx.showToast({
      title: '请点击右上角分享',
      icon: 'none',
      duration: 2000
    });
  },

  copyInviteCode() {
    const { invite, profile } = this.data;
    if (!invite) return;

    // 复制邀请码到剪贴板
    wx.setClipboardData({
      data: invite._id,
      success: () => {
        wx.showToast({
          title: '邀请码已复制',
          icon: 'success'
        });
      }
    });
  },

  async handleCancel() {
    const { invite } = this.data;
    const userInfo = wx.getStorageSync('userInfo');

    if (!invite) return;

    wx.showModal({
      title: '确认取消',
      content: '确定要取消邀请吗？',
      success: async (res) => {
        if (res.confirm) {
          try {
            await inviteDB.cancel(invite._id, userInfo.uid);
            wx.showToast({ title: '已取消', icon: 'success' });
            this.loadUserData();
          } catch (err) {
            wx.showToast({ title: '取消失败', icon: 'none' });
          }
        }
      }
    });
  },

  goToPartner() {
    wx.switchTab({ url: '/pages/partner/index' });
  },

  showRemovePartnerModal() {
    this.setData({ showRemovePartnerModal: true });
  },

  hideRemovePartnerModal() {
    this.setData({ showRemovePartnerModal: false });
  },

  async handleRemovePartner() {
    const { profile, partnerProfile } = this.data;
    const userInfo = wx.getStorageSync('userInfo');

    if (!profile || !partnerProfile || !userInfo) return;

    try {
      wx.showLoading({ title: '处理中...' });

      const res = await wx.cloud.callFunction({
        name: 'removePartner',
        data: {
          userId: userInfo.uid,
          partnerId: partnerProfile.uid
        }
      });

      wx.hideLoading();

      if (res.result && res.result.success) {
        const updatedProfile = { ...profile };
        delete updatedProfile.partnerId;
        wx.setStorageSync('userProfile', updatedProfile);

        wx.showToast({ title: '已解除配对', icon: 'success' });

        this.setData({
          showRemovePartnerModal: false,
          invite: null,
          partnerProfile: null
        });

        setTimeout(() => {
          this.loadUserData();
        }, 500);
      } else {
        wx.showToast({ title: res.result?.errMsg || '操作失败', icon: 'none' });
      }
    } catch (err) {
      wx.hideLoading();
      console.error('解除配对失败:', err);
      wx.showToast({ title: '操作失败', icon: 'none' });
    }
  },

  // 分享配置
  onShareAppMessage() {
    const { invite, profile } = this.data;
    if (!invite) return {};

    return {
      title: `${profile.name || '我'}邀请你一起完成100天健康计划`,
      path: `/pages/invite-accept/index?inviteId=${invite._id}`,
      imageUrl: '/images/share-invite.png'
    };
  }
});
