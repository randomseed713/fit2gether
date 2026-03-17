// pages/invite-accept/index.js
const { inviteDB, userDB, formatDisplayDate } = require('../../utils/db');

Page({
  data: {
    loading: false,
    error: null,
    invite: null,
    inviteId: null,
    inputInviteId: '',
    profile: null,
    hasPartner: false,
    createdTime: '',
    remainingTime: ''
  },

  onLoad(options) {
    const { inviteId } = options;
    if (inviteId) {
      // 从URL参数获取邀请ID
      this.setData({ inviteId, loading: true });
      this.loadInviteData(inviteId);
    }
    // 没有inviteId时，显示输入界面
  },

  onInviteIdInput(e) {
    this.setData({ inputInviteId: e.detail.value.trim() });
  },

  handleConfirmInviteId() {
    const { inputInviteId } = this.data;
    if (!inputInviteId) {
      wx.showToast({ title: '请输入邀请码', icon: 'none' });
      return;
    }

    this.setData({ inviteId: inputInviteId, loading: true, error: null });
    this.loadInviteData(inputInviteId);
  },

  pasteFromClipboard() {
    wx.getClipboardData({
      success: (res) => {
        if (res.data) {
          this.setData({ inputInviteId: res.data.trim() });
          wx.showToast({ title: '已粘贴', icon: 'success' });
        }
      },
      fail: () => {
        wx.showToast({ title: '剪贴板为空', icon: 'none' });
      }
    });
  },

  resetAndRetry() {
    this.setData({
      loading: false,
      error: null,
      invite: null,
      inviteId: null,
      inputInviteId: ''
    });
  },

  async loadInviteData(inviteId) {
    try {
      // 直接从数据库获取邀请详情
      const invite = await inviteDB.getById(inviteId);

      if (!invite) {
        this.setData({ loading: false, error: '邀请不存在' });
        return;
      }

      // 检查邀请状态
      if (invite.status !== 'pending') {
        const errorMessages = {
          accepted: '邀请已被接受',
          rejected: '邀请已被拒绝',
          expired: '邀请已过期',
          cancelled: '邀请已被取消'
        };
        this.setData({
          loading: false,
          error: errorMessages[invite.status] || '邀请无效'
        });
        return;
      }

      // 检查登录状态
      const userInfo = wx.getStorageSync('userInfo');
      const profile = wx.getStorageSync('userProfile');

      if (!userInfo) {
        // 未登录，跳转到登录页，带上邀请ID
        wx.setStorageSync('pendingInviteId', inviteId);
        wx.redirectTo({ url: '/pages/login/index' });
        return;
      }

      // 检查是否自己邀请自己
      if (invite.inviterId === userInfo.uid) {
        this.setData({ loading: false, error: '不能接受自己的邀请' });
        return;
      }

      // 检查角色匹配
      if (profile && invite.inviterRole === profile.role) {
        this.setData({ loading: false, error: '只能邀请异性伴侣' });
        return;
      }

      // 检查是否有伴侣
      const hasPartner = !!(profile && profile.partnerId);

      // 计算时间信息
      const createdTime = this.formatTimeAgo(invite.createdAt);
      const remainingTime = this.formatRemainingTime(invite.expiresAt);

      this.setData({
        loading: false,
        invite,
        profile,
        hasPartner,
        createdTime,
        remainingTime
      });

    } catch (err) {
      console.error('加载邀请失败:', err);
      this.setData({ loading: false, error: '加载失败，请重试' });
    }
  },

  formatTimeAgo(dateStr) {
    const date = new Date(dateStr);
    const now = new Date();
    const diff = now - date;
    const hours = Math.floor(diff / (1000 * 60 * 60));

    if (hours < 1) {
      return '刚刚';
    } else if (hours < 24) {
      return `${hours}小时前`;
    } else {
      return formatDisplayDate(dateStr);
    }
  },

  formatRemainingTime(expiresAt) {
    const now = new Date();
    const expire = new Date(expiresAt);
    const diff = expire - now;

    if (diff <= 0) {
      return '已过期';
    }

    const hours = Math.floor(diff / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

    if (hours > 0) {
      return `${hours}小时${minutes}分`;
    } else {
      return `${minutes}分钟`;
    }
  },

  async handleAccept() {
    const { invite, hasPartner } = this.data;
    const userInfo = wx.getStorageSync('userInfo');

    if (!invite || !userInfo) return;

    // 如果有伴侣，先确认
    if (hasPartner) {
      wx.showModal({
        title: '确认接受',
        content: '接受新邀请将解除与当前伴侣的关系，确定要继续吗？',
        success: async (res) => {
          if (res.confirm) {
            await this.doAccept(invite._id, userInfo.uid);
          }
        }
      });
    } else {
      await this.doAccept(invite._id, userInfo.uid);
    }
  },

  async doAccept(inviteId, userId) {
    try {
      wx.showLoading({ title: '处理中...' });

      // 调用云函数
      const res = await wx.cloud.callFunction({
        name: 'acceptInvite',
        data: { inviteId, userId }
      });

      wx.hideLoading();

      if (res.result && res.result.success) {
        // 更新本地存储的用户档案
        const profile = wx.getStorageSync('userProfile') || {};
        profile.partnerId = await this.getPartnerId(userId);
        wx.setStorageSync('userProfile', profile);

        wx.showToast({ title: '配对成功！', icon: 'success' });

        setTimeout(() => {
          wx.switchTab({ url: '/pages/home/index' });
        }, 1500);
      } else {
        wx.showToast({
          title: res.result.errMsg || '接受失败',
          icon: 'none'
        });
      }
    } catch (err) {
      wx.hideLoading();
      console.error('接受邀请失败:', err);
      wx.showToast({ title: '操作失败，请重试', icon: 'none' });
    }
  },

  async getPartnerId(userId) {
    const user = await userDB.get(userId);
    return user ? user.partnerId : null;
  },

  async handleReject() {
    const { invite } = this.data;

    if (!invite) return;

    wx.showModal({
      title: '确认拒绝',
      content: '确定要拒绝这个邀请吗？',
      success: async (res) => {
        if (res.confirm) {
          try {
            await inviteDB.reject(invite._id);
            wx.showToast({ title: '已拒绝', icon: 'success' });
            setTimeout(() => {
              wx.switchTab({ url: '/pages/home/index' });
            }, 1500);
          } catch (err) {
            wx.showToast({ title: '操作失败', icon: 'none' });
          }
        }
      }
    });
  },

  goHome() {
    wx.switchTab({ url: '/pages/home/index' });
  }
});
